// B502a1a: an install outside the app queue (signing.install) gives a free Apple ID's app its own App ID first.
import test from "node:test";
import assert from "node:assert/strict";
import { installOnDevice, forgetRoute } from "./route.js";
import { SIGN_IN_ROW, SIGN_IN_TITLE, openFreeGroup } from "./freeappid.js";
import { format, settingsRoute } from "../router.js";
import { STORAGE_KEY } from "../core/installroute.js";
import { b64encode } from "../core/gsa.js";

const TEAM = "TEAM123456";
const HELD = `com.setup.app.${TEAM}`;
const store = new Map([[STORAGE_KEY, "iphone"]]);
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
};

function shell({ free = true, install = null, inspect = null } = {}) {
  const calls = [];
  return { calls, call: async (m, p) => {
    calls.push([m, p]);
    if (m === "idevice.status") return { paired: true, vpn: { available: true } };
    if (m === "signing.status") return { identity: { name: "C", profile: { team: TEAM, appId: HELD, free, wildcard: false } } };
    if (m === "signing.installed") return { apps: [] };
    if (m === "signing.inspect") return inspect ? inspect(p) : { token: "look", app: { bundleId: "com.real", name: "Real" } };
    if (m === "signing.install") return install ? install(p) : { bundleId: `com.real.${TEAM}`, originalBundleId: "com.real" };
    return {};
  } };
}
function portal() {
  const made = [];
  return { made,
    listAppIds: async () => ({ appIds: [] }),
    addAppId: async (team, identifier) => { made.push(identifier); return { appIdId: `id-${identifier}`, identifier }; },
    downloadProfile: async (team, appIdId) => ({ encodedProfile: new TextEncoder().encode(appIdId) }),
  };
}
function page() {
  const h = { cancelled: false, failure: null, hidden: false, lines: [], cancels: [],
    set: () => {}, hide: () => { h.hidden = true; }, done: () => {}, finish: () => {}, fail: (m) => { h.failure = m; },
    onCancel: (f) => h.cancels.push(f),
    page: { raw: (l) => h.lines.push(l), step: () => {}, help: () => {}, close: () => { h.closed = true; } },
    tap: () => { h.cancelled = true; for (const f of h.cancels) f(); } };
  return h;
}
async function run(opts, { native, p = portal(), session, alert, openGroup, signIn, h = page() } = {}) {
  forgetRoute();
  const ok = await installOnDevice(opts, { native, hud: () => h, alert: alert ?? (async () => ({ index: 0 })), openGroup, signIn,
    later: () => {}, follow: () => {}, session: session ?? (async () => ({ portal: p, teamId: TEAM })) });
  return { ok, p, h };
}
const sent = (n, method) => n.calls.filter(([m]) => m === method).map(([, p]) => p);
const order = (n) => n.calls.map(([m]) => m).filter((m) => ["signing.inspect", "signing.addProfile", "signing.install"].includes(m));
const profileOf = (id) => b64encode(new TextEncoder().encode(`id-${id}`));
const taken = () => Object.assign(new Error("app_id_taken: no"), { code: "app_id_taken" });

test("plain Install: the IPA's own bundle ID gets an App ID and profile before signing.install, once", async () => {
  const n = shell();
  const { ok, p } = await run({ url: "https://e.example/a.ipa", name: "A" }, { native: n });
  assert.equal(ok, true);
  assert.deepEqual(p.made, [`com.real.${TEAM}`]);
  assert.deepEqual(order(n), ["signing.inspect", "signing.addProfile", "signing.install"]);
  assert.equal(sent(n, "signing.addProfile")[0].profile, profileOf(`com.real.${TEAM}`));
  const [install] = sent(n, "signing.install");
  assert.deepEqual([install.token, install.url], ["look", undefined]);
});

test("Install a Copy: its choices go with the look's token", async () => {
  const n = shell();
  await run({ url: "https://e.example/a.ipa", name: "A", params: { url: "https://e.example/a.ipa", keepBundleId: false } }, { native: n });
  const [install] = sent(n, "signing.install");
  assert.deepEqual([install.token, install.keepBundleId], ["look", false]);
});

test("Custom Install: the sheet's token isn't looked at again; a typed bundle ID names the App ID", async () => {
  let n = shell();
  let r = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.sheet", params: { token: "t" } }, { native: n });
  assert.deepEqual(r.p.made, [`com.sheet.${TEAM}`]);
  assert.deepEqual(order(n), ["signing.inspect", "signing.addProfile", "signing.install"]);
  assert.deepEqual(sent(n, "signing.inspect"), [{ token: "t" }]); // F463c: asked about that look, nothing downloaded
  n = shell();
  r = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.sheet", params: { token: "t", bundleId: "me.typed" } }, { native: n });
  assert.deepEqual(r.p.made, [`me.typed.${TEAM}`]);
  assert.equal(sent(n, "signing.install").length, 1);
});

test("F463c: signing.inspect's extension App IDs are made and their profiles handed in before the install", async () => {
  const ext = `com.real.${TEAM}.share`;
  const look = () => ({ token: "look", app: { bundleId: "com.real", name: "Real" }, extensionAppIds: [{ path: "PlugIns/Share.appex", appId: ext, name: "Share" }] });
  const n = shell({ inspect: look });
  const { p } = await run({ url: "https://e.example/a.ipa", name: "A" }, { native: n });
  assert.deepEqual(p.made, [`com.real.${TEAM}`, ext]);
  assert.deepEqual(sent(n, "signing.addProfile").map((x) => x.profile), [profileOf(`com.real.${TEAM}`), profileOf(ext)]);
  assert.deepEqual(order(n), ["signing.inspect", "signing.addProfile", "signing.addProfile", "signing.install"]);
  // the Custom Install's choices go with the question
  const c = shell({ inspect: look });
  await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real", params: { token: "t", removeExtensions: ["PlugIns/Widget.appex"] } }, { native: c });
  assert.deepEqual(sent(c, "signing.inspect"), [{ token: "t", removeExtensions: ["PlugIns/Widget.appex"] }]);
  assert.equal(sent(c, "signing.addProfile").length, 2);
});

test("no free profile: no look, no App ID, the url is installed", async () => {
  const n = shell({ free: false });
  const { p } = await run({ url: "https://e.example/a.ipa", name: "A" }, { native: n });
  assert.deepEqual(p.made, []);
  assert.deepEqual(order(n), ["signing.install"]);
  assert.equal(sent(n, "signing.install")[0].url, "https://e.example/a.ipa");
});

test("an older shell without signing.inspect installs the url as before", async () => {
  const n = shell({ inspect: () => { throw new Error("unknown method signing.inspect"); } });
  const { ok } = await run({ url: "https://e.example/a.ipa", name: "A" }, { native: n });
  assert.equal(ok, true);
  assert.equal(sent(n, "signing.install")[0].url, "https://e.example/a.ipa");
});

// The app is installed under its own App ID already, so nothing is asked up front: the shell refuses (a lapsed profile)
function lapsed() {
  const n = shell({ install: () => { throw taken(); } }), call = n.call;
  n.call = async (m, p) => (m === "signing.installed" ? { apps: [{ bundleId: `com.real.${TEAM}`, originalBundleId: "com.real" }] } : call(m, p));
  return n;
}

test("app_id_taken with no session: only the queue's sign-in prompt, and Open closes the progress page for the Free Apple ID group", async () => {
  const n = lapsed();
  const asked = [], went = [];
  const alert = async (o) => { asked.push(o.title); return { index: 1 }; };
  const h = page(), nav = {};
  // the real openFreeGroup, with the page's path and its group stood in
  const openGroup = (deps) => openFreeGroup({ ...deps, nav, path: () => ["signing", "certificate"], wait: async () => {},
    show: () => { went.push([nav.hash, h.closed]); return true; } });
  const { ok } = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real" },
    { native: n, session: async () => null, alert, openGroup, h });
  await new Promise((r) => setImmediate(r));
  assert.equal(ok, false);
  assert.deepEqual(asked, [SIGN_IN_TITLE]);
  assert.equal(h.failure, `${SIGN_IN_ROW}.`);
  assert.deepEqual(went, [[format(settingsRoute(["signing", "certificate"])).replace(/^#/, ""), true]]);
});

test("Open leaves a progress page another job still runs on", async () => {
  const n = lapsed();
  const h = page();
  h.page.finished = false;
  const openGroup = (deps) => openFreeGroup({ ...deps, nav: {}, path: () => ["signing"], wait: async () => {}, show: () => true });
  await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real" },
    { native: n, session: async () => null, alert: async () => ({ index: 1 }), openGroup, h });
  await new Promise((r) => setImmediate(r));
  assert.equal(h.closed, undefined);
});

// B735: with no live sign-in, ask before anything downloads; the same install goes on once signed in
function signer(p = portal()) {
  const s = { p, live: false, asked: [], opened: 0 };
  s.session = async () => (s.live ? { portal: p, teamId: TEAM } : null);
  s.alert = (n, index) => async (o) => { s.asked.push({ ...o, after: n.calls.map(([m]) => m) }); return { index }; };
  s.signIn = async () => { s.opened += 1; s.live = true; return true; };
  return s;
}
const COSTLY = ["signing.inspect", "signing.addProfile", "signing.install", "signing.prepare"];

test("B735: no sign-in: asked before the download, and signing in goes on with the same install, once", async () => {
  const n = shell(), s = signer();
  const { ok } = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real" },
    { native: n, session: s.session, alert: s.alert(n, 1), signIn: s.signIn });
  assert.equal(ok, true);
  assert.deepEqual(s.asked.map((a) => a.title), [SIGN_IN_TITLE]);
  assert.match(s.asked[0].message, /certificate is fine.*sign in.*new app/);
  assert.deepEqual(s.asked[0].after.filter((m) => COSTLY.includes(m)), []);
  assert.deepEqual(s.p.made, [`com.real.${TEAM}`]);
  assert.deepEqual(order(n), ["signing.inspect", "signing.addProfile", "signing.install"]);
  assert.equal(s.opened, 1);
});

test("B735: Cancel on the prompt, or on the sign-in itself: nothing is downloaded or installed", async () => {
  for (const [index, signIn] of [[0, null], [1, async () => false]]) {
    const n = shell(), s = signer(), h = page();
    const { ok } = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real" },
      { native: n, h, session: s.session, alert: s.alert(n, index), signIn: signIn ?? s.signIn });
    assert.equal(ok, false);
    assert.equal(s.asked.length, 1);
    assert.equal(s.opened, 0);
    assert.deepEqual(order(n), []);
    assert.equal(h.failure, null);
  }
});

test("B735: nothing to ask: a paid certificate, an app with its App ID, the held app", async () => {
  const cases = [
    { free: false, bundleId: "com.real" },
    { apps: [{ bundleId: `com.real.${TEAM}`, originalBundleId: "com.real" }], bundleId: "com.real" },
    { apps: [{ bundleId: HELD, originalBundleId: "com.real" }], bundleId: "com.real" },
    { bundleId: "com.setup.app" },
  ];
  for (const { free = true, apps = [], bundleId } of cases) {
    const n = shell({ free }), s = signer(), call = n.call;
    n.call = async (m, p) => (m === "signing.installed" ? { apps } : call(m, p));
    await run({ url: "https://e.example/a.ipa", name: "A", bundleId }, { native: n, session: s.session, alert: s.alert(n, 0), signIn: s.signIn });
    assert.deepEqual(s.asked, [], `${bundleId} ${free} ${apps.length}`);
    assert.equal(sent(n, "signing.install").length, 1);
  }
});

test("B735: a sign-in Apple has ended is asked for again before the download", async () => {
  const n = shell(), s = signer(), stale = portal();
  stale.listAppIds = async () => { throw Object.assign(new Error("expired"), { kind: "session" }); };
  let ended = false;
  const session = async () => (s.live ? { portal: s.p, teamId: TEAM } : ended ? null : { portal: stale, teamId: TEAM, end: () => { ended = true; } });
  const { ok } = await run({ url: "https://e.example/a.ipa", name: "A", bundleId: "com.real" }, { native: n, session, alert: s.alert(n, 1), signIn: s.signIn });
  assert.equal(ok, true);
  assert.equal(ended, true);
  assert.equal(s.asked.length, 1);
});

test("Cancel while the App ID is made: nothing is installed", async () => {
  const n = shell(), p = portal(), h = page();
  const list = p.listAppIds;
  p.listAppIds = async () => { h.tap(); return list(); };
  const { ok } = await run({ url: "https://e.example/a.ipa", name: "A" }, { native: n, p, h });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ok, false);
  assert.deepEqual(sent(n, "signing.install"), []);
});
