// F669a: the Owner Page (src/directory-admin.js) with made-up sources in Node's SQLite with D1's API. No real
// source's name, address or data belongs here.
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { directoryAdmin, sameSecret, TRIES_MAX, TRIES_WINDOW_MS, SIGNED_IN_S } from "./src/directory-admin.js";
import { schema, directory, LISTED_MAX } from "./src/directory.js";
import { FLAG_REPORTS } from "./src/directory-submit.js";
import { d1 } from "./src/d1-sqlite.js";
import w from "./src/index.js";

const NOW = Date.parse("2030-06-15T12:00:00Z"), SECRET = "made-up-owner-password-7Qx";
const BASE = "https://site.example.org", PAGE = `${BASE}/admin/sources`;

const logged = [];
const log = console.log;
console.log = (...a) => logged.push(a.join(" "));

const env = { DIRECTORY: d1(":memory:"), DIRECTORY_ADMIN: SECRET };
const get = (url, cookie, e = env, now = NOW) => directoryAdmin(new Request(url, { headers: cookie ? { Cookie: cookie } : {} }), e, { now });
const post = (password, { ip = "203.0.113.5", e = env, now = NOW, url = PAGE } = {}) => directoryAdmin(new Request(url, { method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": ip, Origin: new URL(url).origin }, body: new URLSearchParams({ password }) }), e, { now });
const cookieOf = (r) => r.headers.get("Set-Cookie")?.split(";")[0] ?? null;

// ---- no secret, or no database: nothing is there
for (const e of [{ DIRECTORY: env.DIRECTORY }, { DIRECTORY: env.DIRECTORY, DIRECTORY_ADMIN: "" }, { DIRECTORY_ADMIN: SECRET }]) {
  for (const r of [await get(PAGE, null, e), await post(SECRET, { e }), await post("", { e }), await get(`${PAGE}/apps?key=x`, null, e)]) {
    assert.equal(r.status, 404);
    assert.equal(r.headers.get("Set-Cookie"), null);
  }
}

// ---- the form, and what every page says about itself
let r = await get(PAGE);
assert.equal(r.status, 200);
assert.match(await r.clone().text(), /<form method="post" action="\/admin\/sources">.*type="password"/s);
const headers = (res) => {
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("X-Robots-Tag"), /noindex/);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
  const csp = res.headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'self'/);
  assert.doesNotMatch(csp, /unsafe|script-src/);
};
headers(r);

// ---- wrong and right passwords
assert.equal(await sameSecret(SECRET, SECRET), true);
for (const no of ["", SECRET.slice(0, -1), SECRET + " ", "x".repeat(5000)]) assert.equal(await sameSecret(no, SECRET), false);
for (const wrong of ["nope", SECRET + "x", "y".repeat(3000)]) {
  r = await post(wrong, { ip: "203.0.113.9" });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("Set-Cookie"), null);
  headers(r);
}
r = await get(`${PAGE}?password=${SECRET}`);
assert.match(await r.text(), /type="password"/, "a password in the URL signs nobody in");
assert.equal(r.headers.get("Set-Cookie"), null);
r = await post(SECRET);
assert.equal(r.status, 303);
assert.equal(r.headers.get("Location"), "/admin/sources");
const set = r.headers.get("Set-Cookie");
for (const flag of ["; Secure", "; HttpOnly", "; SameSite=Strict", `; Max-Age=${SIGNED_IN_S}`, "; Path=/admin/sources"]) assert.ok(set.includes(flag), flag);
assert.ok(!set.includes(SECRET));
const cookie = cookieOf(r);

// ---- the cookie: signed, and it ends
const isForm = async (res) => /type="password"/.test(await res.text());
assert.equal(await isForm(await get(PAGE, cookie)), false);
assert.equal(await isForm(await get(PAGE, `other=1; ${cookie}`)), false);
assert.equal(await isForm(await get(PAGE, cookie, env, NOW + SIGNED_IN_S * 1000 + 1000)), true, "expired");
const [name, value] = cookie.split("="), [end, mac] = value.split(".");
assert.equal(await isForm(await get(PAGE, `${name}=${Number(end) + 3600}.${mac}`)), true, "a later end isn't signed");
assert.equal(await isForm(await get(PAGE, `${name}=${end}.${"0".repeat(64)}`)), true);
assert.equal(await isForm(await get(PAGE, cookie, { ...env, DIRECTORY_ADMIN: "another-password" })), true, "a new password signs out");

// ---- wrong tries are limited per address
const from = "198.51.100.7";
for (let i = 0; i < TRIES_MAX; i++) assert.equal((await post("wrong", { ip: from })).status, 401);
r = await post(SECRET, { ip: from });
assert.equal(r.status, 429, "even the right password waits");
assert.equal(r.headers.get("Set-Cookie"), null);
assert.ok(Number(r.headers.get("Retry-After")) > 0);
headers(r);
assert.equal((await post(SECRET, { ip: "198.51.100.8" })).status, 303, "another address is not held up");
assert.equal((await post(SECRET, { ip: from, now: NOW + TRIES_WINDOW_MS + 1 })).status, 303);
// an IPv6 line is its /64
for (let i = 0; i < TRIES_MAX; i++) await post("wrong", { ip: `2001:db8:1:2::${i + 1}` });
assert.equal((await post(SECRET, { ip: "2001:db8:1:2:ffff::9" })).status, 429);
assert.equal((await post(SECRET, { ip: "2001:db8:1:3::1" })).status, 303);
// tries sent at once can't all pass one old count
const burst = await Promise.all(Array.from({ length: 30 }, () => post("wrong", { ip: "192.0.2.44" })));
assert.equal(burst.filter((x) => x.status === 401).length, TRIES_MAX);
// right sign-ins don't count against the address
for (let i = 0; i < TRIES_MAX * 2; i++) assert.equal((await post(SECRET, { ip: "192.0.2.50" })).status, 303);

// ---- only https, only GET and POST
r = await get("http://site.example.org/admin/sources", cookie);
assert.equal(r.status, 301);
assert.equal(r.headers.get("Location"), PAGE);
assert.equal((await post(SECRET, { url: "http://site.example.org/admin/sources" })).status, 403);
assert.equal((await get("http://127.0.0.1:8787/admin/sources")).status, 200, "a local test server");
for (const method of ["PUT", "DELETE", "OPTIONS"]) {
  r = await w.fetch(new Request(PAGE, { method }), env);
  assert.equal(r.status, 405, method);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), null, method);
}
assert.equal((await get(`${PAGE}/nothing`, cookie)).status, 404);
assert.equal((await w.fetch(new Request(PAGE), env)).status, 200, "routed by src/index.js");
assert.equal((await w.fetch(new Request(PAGE), {})).status, 404);

// ---- the four lists, and everything a source says escaped
await schema(env.DIRECTORY);
const evil = `<script>alert(1)</script>"'&`;
const add = (key, { via = "user", approved = 0, reviewed = 0, place = key, url = `https://${key}.example.org/apps.json`, data = {}, apps = [] } = {}) =>
  env.DIRECTORY.prepare("INSERT INTO directory_sources (key, url, place, via, reviewed, approved, first, data) VALUES (?, ?, ?, ?, ?, ?, '2030-06-01', ?)")
    .bind(key, url, place, via, reviewed, approved, data && JSON.stringify({ name: `Name ${key}`, count: apps.length, apps, ...data })).run();
const report = (source, reason, net) => env.DIRECTORY.prepare("INSERT INTO directory_reports (source, net, reason, at) VALUES (?, ?, ?, ?)").bind(source, net, reason, NOW).run();
await add("submitted", { url: `https://submitted.example.org/a.json?x=${evil}`, data: { name: evil, count: 75 }, apps: [{ n: evil, b: evil, d: evil, i: "", t: "2030-01-02" }] });
await add("approved", { approved: 1, apps: [{ n: "Good App", b: "test.good", d: "Dev", i: "", t: "" }] });
await add("checked", { via: "iOS-Hub", reviewed: 1 });
await add("refused", { approved: -1, data: null });
await add("unread", { via: "GitHub", data: null });
await add("warned", { approved: 1, data: { final: "https://appcake.example.org/x", name: "Warned One" } });
for (const [net, reason] of [["a", "malware"], ["b", "malware"], ["c", "broken"]]) await report("approved", reason, net);

const section = (html, id) => new RegExp(`<h2 id="${id}">.*?(?=<h2 |</body>)`, "s").exec(html)[0];
const env2 = { ...env, ASSETS: { fetch: async () => Response.json({ warnings: [{ host: "appcake.example.org" }] }) } };
r = await get(PAGE, cookie, env2);
headers(r);
let html = await r.text();
assert.doesNotMatch(html, /<script|alert\(1\)<|"'&/);
assert.ok(html.includes("&#60;script&#62;alert(1)&#60;/script&#62;&#34;&#39;&#38;"));
assert.ok(section(html, "waiting").includes("75 apps") && section(html, "waiting").includes("Submitted"));
assert.ok(!html.includes("Name unread"), "nothing to browse in a source never read");
assert.ok(section(html, "listed").includes("Name approved") && section(html, "listed").includes("Name checked"));
assert.ok(!section(html, "listed").includes("Name submitted"));
assert.match(section(html, "reported"), /Name approved.*Reports: Malware 2, Does not work 1/s);
assert.ok(!section(html, "reported").includes("Name checked"));
assert.ok(section(html, "refused").includes("https://refused.example.org/apps.json"));
assert.match(section(html, "refused"), /Warned One.*On the piracy list/s);
assert.match(html, /href="\/admin\/sources\/apps\?key=approved">Browse Apps/);

// ---- one source's apps
r = await get(`${PAGE}/apps?key=approved`, cookie);
headers(r);
assert.match(await r.text(), /Good App.*Dev · test\.good/s);
html = await (await get(`${PAGE}/apps?key=submitted`, cookie)).text();
assert.doesNotMatch(html, /<script/);
assert.match(html, /The newest 1 of 75 apps/);
assert.equal((await get(`${PAGE}/apps?key=${encodeURIComponent(evil)}`, cookie)).status, 404);
assert.equal((await get(`${PAGE}/apps?key=refused`, cookie)).status, 404);
r = await get(`${PAGE}/apps?key=approved`);
assert.equal(r.status, 303, "signed out: back to the form");
assert.equal(await r.text(), "");

// ---- more listed than Find Sources shows: the page says so
const over = /Find Sources shows only the/;
assert.doesNotMatch(await (await get(PAGE, cookie)).text(), over);
for (let i = 0; i < LISTED_MAX; i++) await add(`many${i}`, { approved: 1 });
assert.match(section(await (await get(PAGE, cookie)).text(), "listed"), over);

// ---- F669b: approve, refuse and clear change what Find Sources lists
env.DIRECTORY = d1(":memory:");
await schema(env.DIRECTORY);
const act = (action, key, { cookie: c = cookie, origin = BASE, site: fetchSite = "same-origin", from = "waiting", e = env } = {}) =>
  directoryAdmin(new Request(PAGE, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded",
    ...(c ? { Cookie: c } : {}), ...(origin ? { Origin: origin } : {}), ...(fetchSite ? { "Sec-Fetch-Site": fetchSite } : {}) },
    body: new URLSearchParams({ action, key, from }) }), e, { now: NOW });
const find = async () => (await directory(new Request(`${BASE}/api/directory.json`), env, null, { cache: null })).json();
const names = async () => (await find()).map((s) => s.name).sort();
const approvedOf = async (key) => (await env.DIRECTORY.prepare("SELECT approved FROM directory_sources WHERE key = ?").bind(key).first()).approved;
await add("one", { place: "gh:made-up/one", apps: [{ n: "A", b: "test.a", d: "", i: "", t: "" }] });
await add("twin", { place: "gh:made-up/one", approved: -1, data: null });
await add("two", { via: "iOS-Hub", reviewed: 1 });
for (let i = 0; i < FLAG_REPORTS; i++) await report("two", "malware", `n${i}`);
assert.deepEqual(await names(), ["Name two"]);

const buttons = (html, id, key) => [...(new RegExp(`name="key" value="${key}">.*?</form>`, "s").exec(section(html, id))?.[0] ?? "").matchAll(/value="(approve|refuse|clear)"/g)].map((m) => m[1]);
html = await (await get(PAGE, cookie)).text();
assert.deepEqual(buttons(html, "listed", "two"), ["refuse", "clear"], "nothing to approve in a listed source");
assert.deepEqual(buttons(html, "reported", "two"), ["refuse", "clear"]);
for (const bad of [{ origin: "https://evil.example.com" }, { origin: "null" }, { origin: null }, { site: "cross-site" }, { site: "same-site" }]) {
  for (const action of ["approve", "refuse", "clear"]) assert.equal((await act(action, "two", bad)).status, 403, JSON.stringify(bad));
}
r = await directoryAdmin(new Request(PAGE, { method: "POST", headers: { Origin: "https://evil.example.com" }, body: new URLSearchParams({ password: SECRET }) }), env, { now: NOW });
assert.equal(r.status, 403, "no cross-site sign-in either");
assert.equal(r.headers.get("Set-Cookie"), null);
for (const c of [null, `${name}=${end}.${"0".repeat(64)}`]) {
  for (const action of ["approve", "refuse", "clear"]) {
    r = await act(action, "two", { cookie: c });
    assert.equal(r.status, 401);
    headers(r);
  }
}
assert.equal((await act("delete", "two")).status, 400);
assert.equal((await act("approve", "nothing")).status, 404);
assert.equal(await approvedOf("two"), 0);
assert.equal(await approvedOf("twin"), -1);
assert.equal((await find())[0].flag, "malware");

// a browser without Sec-Fetch-Site is taken by its Origin
r = await act("clear", "two", { site: null, from: "reported" });
assert.equal(r.status, 303);
assert.equal(r.headers.get("Location"), "/admin/sources#reported");
assert.equal((await find())[0].flag, undefined);
r = await act("refuse", "two", { from: "\"><evil>" });
assert.equal(r.headers.get("Location"), "/admin/sources");
assert.equal(await approvedOf("two"), -1);
assert.deepEqual(await names(), []);

html = await (await get(PAGE, cookie)).text();
assert.deepEqual(buttons(html, "refused", "two"), ["approve"]);
assert.deepEqual(buttons(html, "refused", "one"), ["approve"], "refused through its twin");

assert.equal((await act("approve", "one")).status, 303);
assert.equal(await approvedOf("one"), 1);
assert.equal(await approvedOf("twin"), 0, "the place's refusal is lifted");
assert.deepEqual(await names(), ["Name one"]);
await act("approve", "two");
assert.deepEqual(await names(), ["Name one", "Name two"]);
html = await (await get(PAGE, cookie)).text();
assert.deepEqual(buttons(html, "listed", "one"), ["refuse"]);

// ---- a database that fails says so, and no password reaches the log
const broken = { ...env, DIRECTORY: { prepare: () => { throw new Error("database down"); }, batch: async () => { throw new Error("database down"); } } };
assert.equal((await post(SECRET, { e: broken })).status, 503);
assert.equal((await get(PAGE, cookie, broken)).status, 503);
assert.ok(logged.length && !logged.some((l) => l.includes(SECRET)));

console.log = log;
console.log("test-directory-admin: ok");
