// F280: push notifications (src/push.js) against Node's SQLite with D1's API and a fake APNs that checks the provider
// token's signature, the topic, the host and the payload. tools/check.sh runs it with the other worker/test*.mjs.
import assert from "node:assert/strict";
import w from "./src/index.js";
import { push, runPushCheck, parseRegistration, offers, updatesFor, expiringFor, alertFor, keepNotified, pushConfig, badgeFor,
  runs, resetPushCache, APNS_PROD, APNS_DEV, EXPIRY_WARN, SELF_ID, MAX_SOURCES_RUN, MAX_OUTBOUND_RUN, MAX_DEVICES_RUN,
  RUN_LIST_BYTES, SOURCE_MAX_BYTES, RUN_SOURCE_BYTES,
  SOURCE_MAX_VALUES } from "./src/push.js";
import { rateLimiter } from "./src/account.js";
import { d1 } from "./src/d1-sqlite.js";
import { NAME } from "../web/app/brand.js";

const subtle = crypto.subtle;
const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const pkcs8 = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString("base64").replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
const unb64 = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

const TOKEN_A = "a".repeat(64), TOKEN_B = "b1".repeat(32), TOKEN_DEAD = "d".repeat(64);
const SRC = "https://apps.example/source.json", SELF_SRC = "https://ifizbox.example/repo/source.json";
const sources = {
  [SRC]: { apps: [
    { name: "Velvet", bundleIdentifier: "com.example.velvet", versions: [{ version: "2.0", minOSVersion: "17.0" }, { version: "1.5" }] },
    { name: "Ember", bundleIdentifier: "com.example.ember", version: "3.1" },
    { name: "Same", bundleIdentifier: "com.example.same", versions: [{ version: "1.0" }] },
  ] },
  [SELF_SRC]: { apps: [{ name: NAME, bundleIdentifier: SELF_ID, versions: [{ version: "9.9" }] }] },
};

// The fake APNs: records each push, answers 410 for TOKEN_DEAD, and checks the JWT against the public key.
const sent = [];
const fetcher = async (url, init = {}) => {
  url = String(url);
  if (sources[url]) return new Response(JSON.stringify(sources[url]), { headers: { "Content-Type": "application/json" } });
  const m = /^(https:\/\/[^/]+)\/3\/device\/([0-9a-f]+)$/.exec(url);
  if (!m) return new Response("nope", { status: 404 });
  const h = init.headers;
  const [head, body, sig] = h.authorization.replace(/^bearer /, "").split(".");
  assert.ok(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, unb64(sig), new TextEncoder().encode(`${head}.${body}`)), "JWT signed with the key");
  assert.deepEqual(JSON.parse(unb64(head)), { alg: "ES256", kid: "KEY1234567" });
  assert.equal(JSON.parse(unb64(body)).iss, "S8NFX3A2LT");
  sent.push({ host: m[1], token: m[2], topic: h["apns-topic"], type: h["apns-push-type"], payload: JSON.parse(init.body) });
  if (m[2] === TOKEN_DEAD) return new Response(JSON.stringify({ reason: "Unregistered" }), { status: 410 });
  return new Response(null, { status: 200 });
};

const db = d1(":memory:");
const env = { PUSH: db, APNS_KEY: pem, APNS_KEY_ID: "KEY1234567", APNS_TEAM_ID: "S8NFX3A2LT" };
const call = (path, body, { e = env, method = "POST", now = 1_000_000, limit = rateLimiter({ rate: 1000, writes: 1000 }) } = {}) =>
  push(new Request("https://ifizbox.example" + path, { method, headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body) }), e, { fetcher, now, limit, testLimit });
const testLimit = rateLimiter({ rate: 3, writes: 3 });

// config: no database, no key, then on
assert.deepEqual(pushConfig({}), { enabled: false, reason: "no_database", topics: [SELF_ID] });
assert.equal(pushConfig({ PUSH: db }).reason, "no_key");
assert.equal(pushConfig(env).enabled, true);
assert.deepEqual(pushConfig({ ...env, APNS_TOPICS: "a.b, c.d" }).topics, ["a.b", "c.d"]);
let r = await call("/api/push", undefined, { method: "GET", e: {} });
assert.deepEqual(await r.json(), { enabled: false, reason: "no_database", topics: [SELF_ID] });
assert.equal((await call("/api/push/register", { token: TOKEN_A }, { e: {} })).status, 503);
assert.equal((await call("/api/push/nope", {})).status, 404);
assert.equal((await call("/api/push/register", undefined, { method: "GET" })).status, 405);
// routed by the Worker itself
r = await w.fetch(new Request("https://ifizbox.example/api/push"), {});
assert.equal((await r.json()).enabled, false);

// registration rules
assert.equal(parseRegistration({ token: "xyz", environment: "production", topic: SELF_ID }).ok, false);
assert.equal(parseRegistration({ token: TOKEN_A, environment: "sandbox", topic: SELF_ID }).ok, false);
let p = parseRegistration({ token: TOKEN_A, environment: "production", topic: "com.you.ifizbox" });
assert.equal(p.code, "wrong_topic", "a copy renamed by its signer can't be reached with this key");
p = parseRegistration({ token: TOKEN_A.toUpperCase(), environment: "development", topic: SELF_ID, team: "ABCDE12345",
  apps: [{ id: "a", version: "1", source: "ftp://x" }, { id: "b", version: "1", source: SRC }, { id: "", version: "1", source: SRC }],
  expires: [{ id: SELF_ID, name: NAME, at: "2026-11-20T00:00:00Z" }, { id: "x", at: "never" }] });
assert.equal(p.device.token, TOKEN_A);
assert.deepEqual(p.device.apps, [{ id: "b", name: "b", version: "1", source: SRC }]);
assert.deepEqual(p.device.expires, [{ id: SELF_ID, name: NAME, at: "2026-11-20T00:00:00.000Z" }]);
assert.equal(p.device.team, "ABCDE12345", "any team: APNs goes by topic, not by who signed the copy");

// what a source offers
assert.ok(runs("17.0", null, "17.1") && !runs("17.0", null, "16.7") && runs(null, "16", "16.7.2") && !runs(null, "16", "17.0"));
assert.deepEqual(offers(sources[SRC], "16.7")["com.example.velvet"], { name: "Velvet", version: "1.5" }, "the newest that runs here");
assert.deepEqual(offers(JSON.stringify(sources[SRC]), "17.2")["com.example.velvet"].version, "2.0");
assert.equal(offers(sources[SRC])["com.example.ember"].version, "3.1", "AltStore 1.x: the version on the app");
assert.deepEqual(offers("not json"), {});

const dev = { apps: [
  { id: "com.example.velvet", name: "Velvet", version: "1.0", source: SRC },
  { id: "com.example.ember", name: "Ember", version: "3.1", source: SRC },
  { id: "com.example.same", name: "Same", version: "1.0", source: SRC },
], known: [], notified: [] };
const by = { [SRC]: offers(sources[SRC], "17.2") };
assert.deepEqual(updatesFor(dev, by).map((u) => u.key), ["com.example.velvet 2.0"]);
assert.deepEqual(updatesFor({ ...dev, known: ["com.example.velvet 2.0"] }, by), [], "already on screen");
assert.deepEqual(updatesFor({ ...dev, notified: ["com.example.velvet 2.0"] }, by), [], "pushed before");
assert.deepEqual(updatesFor(dev, {}), [], "a source that failed tells nothing");
assert.deepEqual(keepNotified(["com.example.velvet 2.0", "com.example.ember 3.1", "gone.app 2", "expires x 2026-01-01T00:00:00.000Z"], dev),
  ["com.example.velvet 2.0"], "installed, or no longer followed: forgotten");

// B207: an update push's badge: Changes' counted rows plus updates not on screen, never under what it pushes
assert.equal(badgeFor(dev, by), 1, "Velvet 2.0, not on screen");
assert.equal(badgeFor({ ...dev, known: ["com.example.velvet 2.0", "other.app 4"] }, by), 2, "two rows on screen");
assert.equal(badgeFor({ ...dev, known: ["com.example.velvet 1.9"] }, by), 1, "a newer version of a counted row is the same row");
// an ignored version sits in `known` but not in `counted`: its next version counts, the ignored one doesn't
assert.equal(badgeFor({ ...dev, known: ["com.example.velvet 2.0"], counted: [] }, by), 0, "the ignored version itself");
assert.equal(badgeFor({ ...dev, known: ["com.example.velvet 1.9"], counted: [] }, by), 1, "the version after the ignored one");
assert.equal(badgeFor({ ...dev, known: ["com.example.velvet 2.0"], counted: [] }, by, [{ id: "com.example.velvet" }]), 1, "never under the push");
// B264: once an app's install ends, the page's recount sends its new version (core/push.js syncPush): a later push
// never puts the old count back. A re-sign changes no version and is never in this count (only the page counts it).
const installed = { ...dev, apps: dev.apps.map((a) => (a.id === "com.example.velvet" ? { ...a, version: "2.0" } : a)) };
assert.equal(badgeFor({ ...installed, known: [] }, by), 0, "Velvet 2.0 installed: no longer counted");
assert.equal(parseRegistration({ token: TOKEN_A, environment: "production", topic: SELF_ID, counted: ["a 1", 3, ""] }).device.counted.length, 2);
assert.equal(parseRegistration({ token: TOKEN_A, environment: "production", topic: SELF_ID }).device.counted, null);

// the alerts
assert.deepEqual(alertFor([{ id: SELF_ID, name: NAME, version: "9.9" }], []).title, `${NAME} 9.9`);
let a = alertFor([{ id: "x", name: "Velvet", version: "2.0" }, { id: SELF_ID, name: NAME, version: "9.9" }], []);
assert.deepEqual([a.title, a.body, a.url], ["2 Updates", `${NAME} 9.9 and Velvet 2.0`, "#/changes"]);
const now = Date.parse("2026-11-19T12:00:00Z");
const soon = [{ id: SELF_ID, name: NAME, at: new Date(now + 5 * 3600000).toISOString() }];
assert.equal(expiringFor({ expires: soon }, now).length, 1);
assert.equal(expiringFor({ expires: [{ id: "a", name: "A", at: new Date(now + EXPIRY_WARN + 60000).toISOString() }] }, now).length, 0);
assert.equal(expiringFor({ expires: soon, notified: [`expires ${SELF_ID} ${soon[0].at}`] }, now).length, 0, "warned once");
a = alertFor([], expiringFor({ expires: soon }, now), now);
assert.ok(a.body.startsWith(`${NAME}'s signature expires in 5 hours. Re-sign it`), a.body);
assert.equal(alertFor([], []), null);

// register, status, test push, unregister
const reg = { token: TOKEN_A, environment: "production", topic: SELF_ID, team: "S8NFX3A2LT", version: "1.0", ios: "17.2",
  apps: [...dev.apps, { id: SELF_ID, name: NAME, version: "1.0", source: SELF_SRC }], known: [], expires: [] };
r = await call("/api/push/register", reg);
assert.deepEqual(await r.json(), { ok: true, enabled: true, reason: null });
assert.equal((await call("/api/push/register", { ...reg, topic: "com.you.ifizbox" })).status, 400);
assert.deepEqual(await (await call("/api/push/status", { token: TOKEN_A })).json(),
  { registered: true, lastPush: null, lastStatus: null, enabled: true, reason: null });
assert.equal((await (await call("/api/push/status", { token: TOKEN_B })).json()).registered, false);
assert.equal((await call("/api/push/test", { token: TOKEN_B })).status, 404);
resetPushCache();
r = await call("/api/push/test", { token: TOKEN_A });
assert.deepEqual(await r.json(), { ok: true, status: 200, reason: null, registered: true });
assert.deepEqual([sent.at(-1).host, sent.at(-1).topic, sent.at(-1).type, sent.at(-1).payload.aps.alert.title], [APNS_PROD, SELF_ID, "alert", "Test Push"]);
assert.equal((await (await call("/api/push/status", { token: TOKEN_A })).json()).lastPush, new Date(1_000_000).toISOString());
assert.equal((await call("/api/push/test", { token: TOKEN_A }, { e: { PUSH: db } })).status, 503, "no key: no test push");
for (let i = 0; i < 2; i++) await call("/api/push/test", { token: TOKEN_A });
assert.equal((await call("/api/push/test", { token: TOKEN_A })).status, 429, "three a minute");

// the scheduled run: one push for both updates, none the next time, development host for a development profile
await call("/api/push/register", { ...reg, token: TOKEN_B, environment: "development", ios: "16.0", known: ["com.example.velvet 1.5"] });
await call("/api/push/register", { ...reg, token: TOKEN_DEAD });
sent.length = 0;
let c = await runPushCheck(env, { fetcher, now });
assert.deepEqual([c.devices, c.sources, c.pushed, c.gone], [3, 2, 2, 1]);
const toA = sent.find((s) => s.token === TOKEN_A), toB = sent.find((s) => s.token === TOKEN_B);
assert.deepEqual([toA.host, toA.payload.aps.alert.title, toA.payload.aps.alert.body, toA.payload.url],
  [APNS_PROD, "2 Updates", `${NAME} 9.9 and Velvet 2.0`, "#/changes"]);
assert.equal(toA.payload.aps.badge, 2, "B207: an update push badges the icon");
assert.equal(toB.payload.aps.badge, 2, "B207: Velvet 1.5 on its screen plus the push");
assert.deepEqual([toB.host, toB.payload.aps.alert.title], [APNS_DEV, `${NAME} 9.9`], "Velvet 1.5 (iOS 16) is already on its screen");
assert.equal((await (await call("/api/push/status", { token: TOKEN_DEAD })).json()).registered, false, "APNs said gone: forgotten");
sent.length = 0;
c = await runPushCheck(env, { fetcher, now: now + 1800000 });
assert.deepEqual([c.devices, c.pushed, sent.length], [2, 0, 0], "each update pushed once");
// re-registering keeps that, and a newer version pushes again
await call("/api/push/register", reg);
sources[SRC].apps[1].version = "3.2";
c = await runPushCheck(env, { fetcher, now: now + 3600000 });
assert.equal(sent.find((s) => s.token === TOKEN_A).payload.aps.alert.body, "Ember 3.2");
// the expiry warning
sent.length = 0;
await call("/api/push/register", { ...reg, expires: soon });
await runPushCheck(env, { fetcher, now });
assert.equal(sent.find((s) => s.token === TOKEN_A).payload.aps.alert.title, "Signature Expiring");
assert.equal(sent.find((s) => s.token === TOKEN_A).payload.aps.badge, undefined, "B207: an expiry warning leaves the badge alone");
// B207: `counted` is kept and read back; a table made before it gets the column
await call("/api/push/register", { ...reg, known: ["com.example.velvet 2.0"], counted: [] });
assert.equal((await db.prepare("SELECT counted FROM push_devices WHERE token = ?").bind(TOKEN_A).first()).counted, "[]");
await call("/api/push/register", reg);
assert.equal((await db.prepare("SELECT counted FROM push_devices WHERE token = ?").bind(TOKEN_A).first()).counted, null, "none sent: null");
{
  const old = d1(":memory:");
  await old.prepare(`CREATE TABLE push_devices (token TEXT PRIMARY KEY, environment TEXT NOT NULL, topic TEXT NOT NULL,
    team TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', ios TEXT NOT NULL DEFAULT '',
    apps TEXT NOT NULL DEFAULT '[]', known TEXT NOT NULL DEFAULT '[]', expires TEXT NOT NULL DEFAULT '[]',
    notified TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL, checked INTEGER NOT NULL DEFAULT 0,
    last_push INTEGER, last_status TEXT)`).run();
  const e = { ...env, PUSH: old };
  assert.equal((await call("/api/push/register", { ...reg, counted: ["x 1"] }, { e })).status, 200, "an older table gets the column");
  assert.equal((await old.prepare("SELECT counted FROM push_devices").first()).counted, '["x 1"]');
}
// gone on unregister, and no key: the run does nothing
assert.deepEqual(await (await call("/api/push/unregister", { token: TOKEN_A })).json(), { ok: true });
assert.equal((await (await call("/api/push/status", { token: TOKEN_A })).json()).registered, false);
assert.deepEqual((await runPushCheck({ PUSH: db }, { fetcher })).enabled, false);
// the scheduled handler logs counts only, never a token
const logs = [];
const log = console.log;
console.log = (...x) => logs.push(x.join(" "));
try { await w.scheduled({}, { ...env, APNS_HOST: "https://apns.example" }, {}); } finally { console.log = log; }
assert.ok(logs.length === 1 && !logs[0].includes(TOKEN_B) && /^push: /.test(logs[0]), logs.join("\n"));

// B796: more followed sources than one run reads. Devices take turns, so each source comes round.
const many = (n, tag) => Array.from({ length: n }, (_, i) => `https://many.example/${tag}/${i}.json`);
const tokenOf = (i) => i.toString(16).padStart(64, "0");
async function fleet(lists) { // one device per list of source URLs -> a run over them
  const e = { ...env, PUSH: d1(":memory:") };
  const fetched = [], pushes = [], version = {}; // version[url]: what that source offers (1.0: nothing new)
  const f = async (url, init) => {
    url = String(url);
    if (!url.startsWith("https://many.example/")) {
      pushes.push({ token: url.split("/").at(-1), ...JSON.parse(init.body) });
      return new Response(null, { status: 200 });
    }
    fetched.push(url);
    return new Response(JSON.stringify({ apps: [{ name: url, bundleIdentifier: url, version: version[url] ?? "1.0" }] }));
  };
  const register = async (i) => assert.equal((await call("/api/push/register", { token: tokenOf(i), environment: "production",
    topic: SELF_ID, apps: lists[i].map((source) => ({ id: source, name: source, version: "1.0", source })) }, { e })).status, 200);
  for (let i = 0; i < lists.length; i++) await register(i);
  let at = now;
  const run = async () => {
    fetched.length = pushes.length = 0;
    const counts = await runPushCheck(e, { fetcher: f, now: (at += 1800000) });
    return { counts, fetched: [...fetched], pushes: [...pushes] };
  };
  const row = (i) => e.PUSH.prepare("SELECT * FROM push_devices WHERE token = ?").bind(tokenOf(i)).first();
  return { run, row, register, version };
}
{ // one source each, more devices than slots: all fetched within two runs
  const urls = many(MAX_SOURCES_RUN + 10, "one");
  const { run } = await fleet(urls.map((u) => [u]));
  const seen = new Set([...(await run()).fetched, ...(await run()).fetched]);
  assert.equal(seen.size, urls.length, "every followed source is fetched within two runs");
}
{ // a device with far more sources than a run reads leaves room for the next one
  const heavy = many(MAX_SOURCES_RUN * 3, "heavy"), light = many(1, "light");
  const { run } = await fleet([heavy, light]);
  assert.ok((await run()).fetched.includes(light[0]), "one device's long list keeps no other device's source out");
}
{ // one device with a few more than a run reads: the rest come next run
  const urls = many(MAX_SOURCES_RUN + 5, "solo");
  const { run } = await fleet([urls]);
  const seen = new Set([...(await run()).fetched, ...(await run()).fetched]);
  assert.equal(seen.size, urls.length, "a device's own list is worked through");
}
{ // a device only partly read keeps its turn and what it was told: no second push, the badge keeps counting
  const urls = many(MAX_SOURCES_RUN + 5, "part"), first = urls[0], last = urls.at(-1);
  const { run, row, register, version } = await fleet([urls]);
  version[first] = version[last] = "2.0";
  let r = await run();
  assert.deepEqual(r.pushes.map((p) => p.aps.badge), [1]);
  assert.equal((await row(0)).checked, 0, "not all read: its old checked time");
  await register(0);
  r = await run();
  assert.deepEqual(r.pushes.map((p) => [p.aps.alert.body, p.aps.badge]), [[`${last} 2.0`, 2]],
    "only the new one; the badge still counts the one from a source not read this time");
  assert.ok((await row(0)).checked > 0, "all read: to the back");
  assert.deepEqual(JSON.parse((await row(0)).notified), [`${first} 2.0`, `${last} 2.0`]);
  for (let i = 0; i < 3; i++) assert.equal((await run()).pushes.length, 0, "never pushed twice");
}
{ // fetches and pushes fit the run's limit; a push that doesn't fit waits, first in line
  const urls = many(MAX_SOURCES_RUN * 2, "push");
  const { run, version } = await fleet(urls.map((u) => [u]));
  for (const u of urls) version[u] = "2.0";
  const told = [];
  for (let i = 0; i < 6; i++) {
    const r = await run();
    assert.ok(r.fetched.length + r.pushes.length <= MAX_OUTBOUND_RUN, "within the limit");
    told.push(...r.pushes.map((p) => p.token));
  }
  assert.deepEqual([told.length, new Set(told).size], [urls.length, urls.length], "everyone told, once");
}
{ // many registrations with long lists can't hold the front of the line for good
  const lists = Array.from({ length: MAX_SOURCES_RUN }, (_, i) => many(3, `long${i}`));
  const { run } = await fleet([...lists, many(1, "last")]);
  const seen = new Set();
  for (let i = 0; i < 2; i++) for (const u of (await run()).fetched) seen.add(u);
  assert.ok(seen.has("https://many.example/last/0.json"), "the one left out goes first next run");
  for (let i = 0; i < 2; i++) for (const u of (await run()).fetched) seen.add(u);
  assert.equal(seen.size, MAX_SOURCES_RUN * 3 + 1, "and everyone's list is worked through");
}
{ // a table made before `seen`, mid-way through: the column is added and the run works
  const old = d1(":memory:");
  await old.prepare(`CREATE TABLE push_devices (token TEXT PRIMARY KEY, environment TEXT NOT NULL, topic TEXT NOT NULL,
    team TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', ios TEXT NOT NULL DEFAULT '',
    apps TEXT NOT NULL DEFAULT '[]', known TEXT NOT NULL DEFAULT '[]', expires TEXT NOT NULL DEFAULT '[]',
    notified TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL, checked INTEGER NOT NULL DEFAULT 0,
    last_push INTEGER, last_status TEXT, counted TEXT)`).run();
  await runPushCheck({ ...env, PUSH: old }, { fetcher, now });
  assert.equal((await old.prepare("SELECT seen FROM push_devices").all()).results.length, 0);
}
// B802: Workers Free allows 1,000 D1 queries a run (a db.batch is one) and 100,000 rows written a day.
function counted(db) { // db -> the same database, counting queries
  const n = { queries: 0 };
  const wrap = (s) => ({ raw: s, bind: (...v) => wrap(s.bind(...v)),
    first: () => { n.queries++; return s.first(); }, all: () => { n.queries++; return s.all(); },
    run: () => { n.queries++; return s.run(); } });
  return { n, db: { prepare: (q) => wrap(db.prepare(q)), batch: (list) => { n.queries++; return db.batch(list.map((s) => s.raw)); } } };
}
// B804: a run reads a slice of the iPhones (10 ms of CPU a run on Free), and the line moves so all get checked.
async function crowd(devices, appsOf) { // iPhone i follows appsOf(i) -> the database, its queries, and a runner
  const real = d1(":memory:"), { n, db } = counted(real);
  await runPushCheck({ ...env, PUSH: db }, { fetcher, now }); // makes the tables
  const insert = real.prepare(`INSERT INTO push_devices (token, environment, topic, apps, created, updated)
    VALUES (?, 'production', ?, ?, 0, 0)`);
  await real.batch(Array.from({ length: devices }, (_, i) => insert.bind(tokenOf(i), SELF_ID, JSON.stringify(appsOf(i)))));
  let at = now;
  const run = () => { n.queries = 0; return runPushCheck({ ...env, PUSH: db }, { fetcher, now: (at += 1800000) }); };
  const unchecked = async () => (await real.prepare("SELECT COUNT(*) AS n FROM push_devices WHERE checked = 0").first()).n;
  return { n, run, unchecked };
}
const ember = (version) => ({ id: "com.example.ember", name: "Ember", version, source: SRC });
{ // 1,200 iPhones, 40 of them with a push to get: at most MAX_DEVICES_RUN a run, and no one twice before all had a turn
  const { n, run, unchecked } = await crowd(1200, (i) => [ember(i < 40 ? "1.0" : "99")]);
  let pushed = 0;
  for (let i = 0; i < 3; i++) {
    const counts = await run();
    assert.ok(counts.devices <= MAX_DEVICES_RUN, `${counts.devices} iPhones read in one run`);
    assert.ok(n.queries <= 1000, `${n.queries} queries`);
    pushed += counts.pushed;
  }
  assert.deepEqual([pushed, await unchecked()], [40, 0], "all checked, each push sent once");
}
{ // long lists: the slice is cut by their size too
  const list = Array.from({ length: 100 }, (_, i) => ({ ...ember("99"), id: `com.example.app${i}` }));
  const each = JSON.stringify(list).length, fit = Math.ceil(RUN_LIST_BYTES / each), devices = fit * 2 + 1;
  const { run, unchecked } = await crowd(devices, () => list);
  for (let i = 0; i < 3; i++) {
    const counts = await run();
    assert.ok(counts.devices <= fit, `${counts.devices} long lists read in one run, ${fit} fit`);
  }
  assert.equal(await unchecked(), 0, "and all get their turn");
}
{ // a list larger than a whole slice is still read
  const huge = Array.from({ length: 500 }, (_, i) => ({ ...ember("99"), id: `com.example.${"x".repeat(150)}${i}`, name: "n".repeat(100) }));
  const known = JSON.stringify(Array.from({ length: 1000 }, () => "k".repeat(300)));
  const real = d1(":memory:");
  await runPushCheck({ ...env, PUSH: real }, { fetcher, now });
  await real.prepare(`INSERT INTO push_devices (token, environment, topic, apps, known, counted, created, updated)
    VALUES (?, 'production', ?, ?, ?, ?, 0, 0)`).bind(tokenOf(1), SELF_ID, JSON.stringify(huge), known, known).run();
  assert.ok(JSON.stringify(huge).length + 2 * known.length > RUN_LIST_BYTES);
  assert.equal((await runPushCheck({ ...env, PUSH: real }, { fetcher, now })).devices, 1);
}
{ // one row written a device a run: no index on `checked`, and a table that had one loses it
  const indexes = async (db) => (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'push_devices_checked'").all()).results.length;
  const fresh = d1(":memory:");
  await runPushCheck({ ...env, PUSH: fresh }, { fetcher, now });
  assert.equal(await indexes(fresh), 0);
  const old = d1(":memory:");
  await old.prepare(`CREATE TABLE push_devices (token TEXT PRIMARY KEY, environment TEXT NOT NULL, topic TEXT NOT NULL,
    team TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', ios TEXT NOT NULL DEFAULT '',
    apps TEXT NOT NULL DEFAULT '[]', known TEXT NOT NULL DEFAULT '[]', expires TEXT NOT NULL DEFAULT '[]',
    notified TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL, updated INTEGER NOT NULL, checked INTEGER NOT NULL DEFAULT 0,
    last_push INTEGER, last_status TEXT)`).run();
  await old.prepare("CREATE INDEX push_devices_checked ON push_devices (checked)").run();
  await runPushCheck({ ...env, PUSH: old }, { fetcher, now });
  assert.equal(await indexes(old), 0, "the old index is dropped");
}
{ // a push check that fails still lets the Tweak Index run
  const tweaks = d1(":memory:"), { n, db } = counted(tweaks);
  const broken = { prepare: () => { throw new Error("push database down"); } };
  const logs = [], log = console.log;
  console.log = (...x) => logs.push(x.join(" "));
  try { await w.scheduled({}, { ...env, PUSH: broken, TWEAKS: db }, {}); } finally { console.log = log; }
  assert.ok(n.queries > 0, "the Tweak Index ran");
  assert.ok(logs.some((l) => /^push: .*push database down/.test(l)), logs.join("\n"));
}
// B803: one iPhone following 20 very large sources keeps the run within 128 MB: it reads a few a run.
{
  const urls = many(20, "big"), e = { ...env, PUSH: d1(":memory:") };
  const body = (mb) => Buffer.from(JSON.stringify({ apps: [{ name: "Big", bundleIdentifier: "big", version: "2.0",
    localizedDescription: "d".repeat(mb << 20) }] }));
  const big = body(1);
  let served = 0, fetched = [];
  const f = async (url) => {
    if (!String(url).startsWith("https://many.example/")) return new Response(null, { status: 200 });
    fetched.push(String(url));
    served += big.length;
    return new Response(big);
  };
  await call("/api/push/register", { token: tokenOf(1), environment: "production", topic: SELF_ID,
    apps: urls.map((source, i) => ({ id: `big${i}`, version: "1.0", source })) }, { e });
  const checked = async () => (await e.PUSH.prepare("SELECT checked FROM push_devices").first()).checked;
  for (let i = 0; i < urls.length && !(await checked()); i++) {
    served = 0; fetched = [];
    const counts = await runPushCheck(e, { fetcher: f, now: now + i * 1800000 });
    assert.ok(served <= RUN_SOURCE_BYTES + 6 * SOURCE_MAX_BYTES, `${served >> 20} MB of sources read in one run`);
    assert.equal(counts.sources, fetched.length, "counts what was read");
  }
  assert.ok(await checked(), "and all are read over later runs");
}
{ // a source over the maximum that doesn't say so is dropped as soon as it passes it
  const e = { ...env, PUSH: d1(":memory:") }, chunk = new Uint8Array(1 << 20).fill(32);
  let pulled = 0;
  const f = async () => new Response(new ReadableStream({ pull(c) {
    if (pulled >= 64) return c.close();
    pulled++; c.enqueue(chunk.slice());
  } }));
  await call("/api/push/register", { ...reg, token: tokenOf(2), apps: [{ id: "a", version: "1", source: SRC }] }, { e });
  await runPushCheck(e, { fetcher: f, now });
  assert.ok(pulled <= (SOURCE_MAX_BYTES >> 20) + 2, `${pulled} MB pulled`);
}
{ // a source of countless tiny entries is left unparsed; a large one of ordinary entries is read
  const e = { ...env, PUSH: d1(":memory:") };
  const entry = { bundleIdentifier: "a", version: "2.0" };
  await call("/api/push/register", { ...reg, token: tokenOf(3), known: [], apps: [{ id: "a", version: "1", source: SRC }] }, { e });
  const run = async (apps) => (await runPushCheck(e, { now,
    fetcher: async (url) => String(url) === SRC ? new Response(JSON.stringify({ apps })) : new Response(null, { status: 200 }) })).pushed;
  assert.equal(await run([entry, ...Array(SOURCE_MAX_VALUES).fill({})]), 0, "too many values");
  assert.equal(await run([{ ...entry, localizedDescription: "d".repeat(1 << 20) }]), 1);
}
// B806: a run parses only RUN_SOURCE_BYTES' worth of sources, by size or by count of values (CPU), and the rest wait.
{
  const parsedPerRun = async (tag, bodies) => {
    const e = { ...env, PUSH: d1(":memory:") }, urls = many(bodies.length, tag);
    await call("/api/push/register", { token: tokenOf(4), environment: "production", topic: SELF_ID,
      apps: urls.map((source, i) => ({ id: `app${i}`, version: "1.0", source })) }, { e });
    const f = async (url) => new Response(urls.includes(String(url)) ? bodies[urls.indexOf(String(url))] : null);
    const perRun = [];
    let seen = 0;
    for (let i = 0; i < bodies.length; i++) {
      await runPushCheck(e, { fetcher: f, now: now + i * 1800000 });
      const row = await e.PUSH.prepare("SELECT checked, seen FROM push_devices").first();
      const n = row.checked ? bodies.length : JSON.parse(row.seen).length;
      perRun.push(n - seen);
      seen = n;
      if (row.checked) return perRun;
    }
    assert.fail(`${tag}: ${seen} of ${bodies.length} sources read after ${bodies.length} runs`);
  };
  const sized = (kb) => JSON.stringify({ apps: [], d: "d".repeat(kb << 10) });
  assert.deepEqual(await parsedPerRun("large", Array(4).fill(sized(1500))), [1, 1, 1, 1]);
  // one large source after small ones isn't left out for ever
  await parsedPerRun("mixed", [sized(100), sized(100), sized(1900), sized(100), sized(100), sized(100), sized(100)]);
  // small in bytes, costly to parse
  const tiny = JSON.stringify({ apps: Array(SOURCE_MAX_VALUES - 10).fill(0) });
  assert.deepEqual(await parsedPerRun("tiny", Array(3).fill(tiny)), [1, 1, 1]);
  assert.deepEqual(await parsedPerRun("small", Array(8).fill(sized(100))), [8], "ordinary sources all in one run");
}
console.log("worker push: ok");
