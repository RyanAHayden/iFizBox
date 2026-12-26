// B502a1: a free Apple ID's apps each get an App ID and profile of their own before the app queue signs them.
import test from "node:test";
import assert from "node:assert/strict";
import { withOwnAppId, pinnedProfile, openFreeGroup, signInFirst, BEAT_MS, SHOW_TRIES, SIGN_IN_ASK, SIGN_IN_CANCELLED,SIGN_IN_ROW, SIGN_IN_TITLE, CHOOSE_THIS_IPHONE, PAIR_THIS_IPHONE } from "./freeappid.js";
import { STORAGE_KEY } from "../core/installroute.js";
import { freeIdPath } from "../screens/settings.js";
import { prepareOnDevice } from "./queue.js";
import { b64encode } from "../core/gsa.js";

const TEAM = "TEAM123456";
const HELD = `com.setup.app.${TEAM}`;
const status = (profile = {}) => ({ identity: { name: "C", profile: { team: TEAM, appId: HELD, free: true, wildcard: false, ...profile } } });

// B740: a free profile installs only through This iPhone, so that is the tests' Install Apps With
globalThis.localStorage = { getItem: (k) => (k === STORAGE_KEY ? "iphone" : null), setItem: () => {}, removeItem: () => {} };
const READY = { paired: true, vpn: { available: true } };

function shell({ st = status(), apps = [], prepare = null, phone = READY } = {}) {
  const calls = [];
  return { calls, call: async (m, p) => {
    calls.push([m, p]);
    if (m === "idevice.status") return phone;
    if (m === "signing.status") return st;
    if (m === "signing.installed") return { apps };
    if (m === "signing.addProfile") return { appId: "x", expires: null };
    if (m === "signing.prepare") return prepare ? prepare(p) : { token: "t", bundleId: `com.a.${TEAM}`, originalBundleId: "com.a" };
    return {};
  } };
}
function portal(existing = [], { add = null } = {}) {
  const made = [];
  return { made,
    listAppIds: async () => ({ appIds: existing }),
    addAppId: async (team, identifier) => { if (add) add(); made.push(identifier); return { appIdId: `id-${identifier}`, identifier }; },
    downloadProfile: async (team, appIdId) => ({ encodedProfile: new TextEncoder().encode(appIdId) }),
  };
}
const session = (p, extra = {}) => async () => ({ portal: p, teamId: TEAM, ...extra });
const handed = (n) => n.calls.filter(([m]) => m === "signing.addProfile").map(([, p]) => p.profile);
const profileOf = (id) => b64encode(new TextEncoder().encode(`id-${id}`));
const taken = () => Object.assign(new Error("app_id_taken: no"), { code: "app_id_taken" });

test("pinnedProfile: only a free profile for one app", async () => {
  assert.deepEqual(await pinnedProfile(shell()), { team: TEAM, appId: HELD });
  assert.equal(await pinnedProfile(shell({ st: status({ free: false }) })), null);
  assert.equal(await pinnedProfile(shell({ st: status({ wildcard: true }) })), null);
  assert.equal(await pinnedProfile(shell({ st: { identity: null } })), null);
});

test("two apps get an App ID and profile each, handed in before they sign", async () => {
  const n = shell(), p = portal();
  const order = [];
  for (const id of ["com.a", "com.b"]) {
    await withOwnAppId({ id, name: id }, { url: "u" }, async () => { order.push(handed(n).length); return { token: id, originalBundleId: id, bundleId: `${id}.${TEAM}` }; },
      { native: n, session: session(p) });
  }
  assert.deepEqual(p.made, [`com.a.${TEAM}`, `com.b.${TEAM}`]);
  assert.deepEqual(handed(n), [profileOf(`com.a.${TEAM}`), profileOf(`com.b.${TEAM}`)]);
  assert.deepEqual(order, [1, 2]);
});

test("a listed App ID is reused, a typed bundle ID names it, a queued Re-sign renews the installed one", async () => {
  const have = { appIdId: `id-com.a.${TEAM}`, identifier: `com.a.${TEAM}` };
  const sign = async () => ({ token: "t" });
  let n = shell(), p = portal([have]);
  await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: n, session: session(p) });
  assert.deepEqual(p.made, []);
  assert.equal(handed(n).length, 1);
  n = shell(); p = portal();
  await withOwnAppId({ id: "com.a" }, { url: "u", bundleId: "me.typed" }, sign, { native: n, session: session(p) });
  assert.deepEqual(p.made, [`me.typed.${TEAM}`]);
  n = shell(); p = portal();
  await withOwnAppId({ id: `com.a.${TEAM}` }, { record: `com.a.${TEAM}` }, sign, { native: n, session: session(p) });
  assert.deepEqual(p.made, [`com.a.${TEAM}`]);
  n = shell(); p = portal();
  await withOwnAppId({ id: "com.old" }, { record: "com.old" }, sign, { native: n, session: session(p) });
  assert.deepEqual([p.made, handed(n)], [[], []]);
});

test("no App ID is spent on an app already under the held one, on another team or without a free profile", async () => {
  const sign = async () => ({ token: "t", originalBundleId: "com.a", bundleId: HELD });
  let p = portal();
  await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell({ apps: [{ bundleId: HELD, originalBundleId: "com.a" }] }), session: session(p) });
  assert.deepEqual(p.made, []);
  p = portal();
  await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell(), session: async () => ({ portal: p, teamId: "OTHER00000" }) });
  assert.deepEqual(p.made, []);
  p = portal();
  await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell({ st: status({ free: false }) }), session: session(p) });
  assert.deepEqual(p.made, []);
});

test("the IPA's bundle ID isn't the listed one: its App ID, and signed again", async () => {
  const n = shell(), p = portal(), dropped = [];
  let signs = 0;
  const r = await withOwnAppId({ id: "row.name" }, { url: "u" }, async () => ({ token: `t${++signs}`, originalBundleId: "com.real", bundleId: HELD }),
    { native: n, session: session(p), discard: (t) => dropped.push(t) });
  assert.deepEqual(p.made, [`row.name.${TEAM}`, `com.real.${TEAM}`]);
  assert.deepEqual([r.token, dropped], ["t2", ["t1"]]);
});

test("F463c: extensions left out for want of a profile get App IDs and profiles, and the app is signed again", async () => {
  const app = `com.a.${TEAM}`, ids = [`${app}.share`, `${app}.widget`];
  const n = shell(), p = portal(), dropped = [];
  let signs = 0;
  const r = await withOwnAppId({ id: "com.a", name: "A" }, { url: "u" }, async () => {
    signs += 1;
    return { token: `t${signs}`, bundleId: app, originalBundleId: "com.a", ...(signs === 1 ? { missingExtensionAppIds: ids } : {}) };
  }, { native: n, session: session(p), discard: (t) => dropped.push(t) });
  assert.deepEqual(p.made, [app, ...ids]);
  assert.deepEqual(handed(n), [app, ...ids].map(profileOf));
  assert.deepEqual([r.token, signs, dropped], ["t2", 2, ["t1"]]);
});

test("F463c: an extension Apple refuses is left out, the other kept; with none the first signed copy stands", async () => {
  const app = `com.a.${TEAM}`, lines = [];
  const refusing = (bad) => {
    const p = portal(), add = p.addAppId;
    p.addAppId = async (team, id) => { if (bad(id)) throw new Error("10 a week"); return add(team, id); };
    return p;
  };
  let signs = 0;
  const sign = async () => ({ token: `t${++signs}`, bundleId: app, originalBundleId: "com.a", missingExtensionAppIds: [`${app}.share`, `${app}.widget`] });
  const n = shell();
  await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: n, session: session(refusing((id) => id.endsWith(".share"))), log: (l) => lines.push(l) });
  assert.deepEqual(handed(n), [app, `${app}.widget`].map(profileOf));
  assert.equal(signs, 2);
  assert.ok(lines.includes(`No App ID ${app}.share: 10 a week`));
  signs = 0;
  const r = await withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell(), session: session(refusing((id) => id !== app)) });
  assert.deepEqual([r.token, signs], ["t1", 1]);
});

test("F463c: a Re-sign hands in the recorded extensions' profiles before it signs", async () => {
  const app = `com.a.${TEAM}`;
  const n = shell({ apps: [{ bundleId: app, originalBundleId: "com.a", extensionAppIds: [`${TEAM}.${app}.share`] }] }), p = portal();
  let before = 0;
  await withOwnAppId({ id: app }, { record: app }, async () => { before = handed(n).length; return { done: [app] }; }, { native: n, session: session(p) });
  assert.deepEqual(p.made, [app, `${app}.share`]);
  assert.equal(before, 2);
});

// Installed under their own App IDs already, so nothing is asked up front: the shell refuses (a lapsed profile)
const OWN = ["com.a", "com.b"].map((id) => ({ bundleId: `${id}.${TEAM}`, originalBundleId: id }));

test("B735: no session, a queued app: asked before signing.prepare; signed in, it signs once", async () => {
  let live = false;
  const p = portal(), n = shell(), asked = [];
  const before = () => n.calls.map(([m]) => m).filter((m) => m === "signing.prepare" || m === "signing.addProfile");
  await withOwnAppId({ id: "com.a" }, { url: "u" }, () => n.call("signing.prepare", { url: "u" }), { native: n,
    session: async () => (live ? { portal: p, teamId: TEAM } : null),
    alert: async (o) => { asked.push([o.title, o.message, before()]); return { index: 1 }; },
    signIn: async () => { live = true; return true; } });
  assert.deepEqual(asked, [[SIGN_IN_TITLE, SIGN_IN_ASK, []]]);
  assert.deepEqual(before(), ["signing.addProfile", "signing.prepare"]);
});

test("B735: Cancel signs nothing; installs waiting together share one prompt; a Re-sign never asks", async () => {
  const asked = [];
  let signs = 0, answer;
  const sign = async () => { signs += 1; return { token: "t" }; };
  const o = { native: shell(), session: async () => null, alert: (a) => { asked.push(a.title); return new Promise((ok) => { answer = ok; }); } };
  const both = ["com.a", "com.b"].map((id) => assert.rejects(withOwnAppId({ id }, { url: "u" }, sign, o), { message: SIGN_IN_CANCELLED, code: "sign_in_cancelled" }));
  await new Promise((ok) => setImmediate(ok));
  answer({ index: 0 });
  await Promise.all(both);
  assert.deepEqual([asked, signs], [[SIGN_IN_TITLE], 0]);
  await withOwnAppId({ id: "com.old" }, { record: "com.old" }, sign, o);
  await withOwnAppId({ id: "com.old", mode: "resign" }, { url: "u" }, sign, o);
  assert.deepEqual([asked.length, signs], [1, 2]);
});

test("B735: a lapsed profile asks again; another Apple ID's sign-in, or a stopped row, goes no further", async () => {
  const alert = async () => ({ index: 1 });
  let live = null;
  const session = async () => live;
  const signIn = async () => { live = { portal: portal(), teamId: "OTHER00000" }; return true; };
  const lapsed = shell({ apps: [{ bundleId: `com.a.${TEAM}`, originalBundleId: "com.a", expires: "2020-01-01T00:00:00Z" }] });
  assert.equal(await signInFirst(lapsed, { bundleId: "com.a", alert, session, signIn }), false);
  const ctl = new AbortController();
  live = null;
  let close;
  const waiting = signInFirst(shell(), { bundleId: "com.a", session, signal: ctl.signal, alert: () => new Promise((ok) => { close = ok; }) });
  await new Promise((ok) => setImmediate(ok));
  ctl.abort();
  assert.equal(await waiting, false);
  close({ index: 0 }); // the shared prompt is answered, so the next test starts without it
});

test("B735: the queue's row is told it isn't quiet while the sign-in is up", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let answer, beats = 0;
  const done = signInFirst(shell(), { bundleId: "com.a", session: async () => null, waiting: () => { beats += 1; },
    alert: () => new Promise((ok) => { answer = ok; }) });
  await new Promise((ok) => setImmediate(ok));
  t.mock.timers.tick(BEAT_MS * 2);
  answer({ index: 0 });
  assert.equal(await done, false);
  t.mock.timers.tick(BEAT_MS);
  assert.equal(beats, 3); // B739: told at once, then each beat
});

test("app_id_taken with no session: one sign-in prompt, and Open is taken", async () => {
  const asked = [];
  let opened = 0, answer;
  const alert = (o) => { asked.push(o); return new Promise((ok) => { answer = ok; }); };
  const o = { native: shell({ apps: OWN }), session: async () => null, alert, go: () => { opened += 1; } };
  for (const id of ["com.a", "com.b"]) {
    await assert.rejects(withOwnAppId({ id }, { url: "u" }, async () => { throw taken(); }, o), { message: SIGN_IN_ROW, code: "app_id_taken" });
  }
  assert.deepEqual(asked.map((a) => a.title), [SIGN_IN_TITLE]);
  answer({ index: 1 });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(opened, 1);
});

test("Open: the run's page goes, then the group's page opens and slides to the group", async () => {
  assert.deepEqual([freeIdPath(true), freeIdPath(false)], [["signing", "certificate"], ["signing"]]);
  for (const busy of [false, true]) {
    const did = [];
    const nav = { set hash(h) { did.push(h); } };
    let drawn = 0;
    const ok = await openFreeGroup({ nav, wait: async () => {}, path: () => freeIdPath(true), show: () => ++drawn === 3,
      runPage: () => ({ busy, putAside: () => did.push("aside"), dismiss: async () => did.push("closed") }) });
    assert.deepEqual([ok, drawn, did], [true, 3, [busy ? "aside" : "closed", "/home/settings/signing/certificate"]]);
  }
  let tries = 0;
  assert.equal(await openFreeGroup({ nav: {}, wait: async () => {}, runPage: () => null, path: () => ["signing"], show: () => { tries += 1; return false; } }), false);
  assert.equal(tries, SHOW_TRIES);
});

test("Apple's refusal is the row's reason; an ended session is dropped", async () => {
  const sign = async () => { throw taken(); };
  const limit = portal([], { add: () => { throw Object.assign(new Error("maximum App ID limit"), { code: 9401 }); } });
  await assert.rejects(withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell(), session: session(limit) }), /10 App IDs a week/);
  let live = true;
  const gone = portal([], { add: () => { throw Object.assign(new Error("expired"), { kind: "session" }); } });
  await assert.rejects(withOwnAppId({ id: "com.a" }, { url: "u" }, sign, { native: shell(),
    session: async () => (live ? { portal: gone, teamId: TEAM, end: () => { live = false; } } : null) }), { message: SIGN_IN_ROW });
  assert.equal(live, false);
});

// B740: one queued install with a free profile, `choice` being Install Apps With
async function queued(t, choice, phone, job = {}) {
  const had = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => choice };
  t.after(() => { globalThis.localStorage = had; });
  const n = shell({ phone }), asked = [];
  const e = await prepareOnDevice({ id: "com.a", name: "A", url: "https://q.example/a.ipa", ...job },
    { tag: "a#1", native: n, alert: async (o) => { asked.push(o.title); return { index: 0 }; } }).then(() => null, (x) => x);
  return { e, asked, signed: n.calls.filter(([m]) => m === "signing.prepare").length };
}

test("B740: Signing Server and a free Apple ID: the queued install says so, asks for no sign-in and signs nothing", async (t) => {
  const r = await queued(t, "server", READY);
  assert.deepEqual([r.e?.code, r.e?.message, r.asked, r.signed], ["free_server", CHOOSE_THIS_IPHONE(), [], 0]);
});

test("B740: with no Network Extensions it says what works; This iPhone unpaired says pair", async (t) => {
  let r = await queued(t, "server", { paired: false });
  assert.deepEqual([r.e.code, r.asked, r.signed], ["free_profile", [], 0]);
  assert.match(r.e.message, /Computer Install/);
  r = await queued(t, "iphone", { paired: false, vpn: { available: true } });
  assert.deepEqual([r.e.message, r.asked, r.signed], [PAIR_THIS_IPHONE(), [], 0]);
});

test("B740: This iPhone ready, or a Re-sign, goes on as before", async (t) => {
  let r = await queued(t, "iphone", READY);
  assert.deepEqual([r.e.message, r.asked], [SIGN_IN_CANCELLED, [SIGN_IN_TITLE]]);
  r = await queued(t, "server", READY, { mode: "resign" });
  assert.deepEqual([r.e, r.signed], [null, 1]);
});

test("prepareOnDevice: with no session the queue's row fails with the sign-in reason", async () => {
  const n = shell({ apps: OWN, prepare: () => { throw taken(); } });
  const asked = [];
  await assert.rejects(prepareOnDevice({ id: "com.a", name: "A", url: "https://q.example/a.ipa" },
    { tag: "a#1", native: n, alert: async (o) => { asked.push(o.title); return { index: 0 }; } }), { message: SIGN_IN_ROW });
  assert.deepEqual(asked, [SIGN_IN_TITLE]);
});
