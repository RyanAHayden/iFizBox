// B775: a paid certificate with no tvOS profile to be had is said before anything downloads. The bridge is faked as the
// app answers: appletv.profile says whether one can be had, and appletv.sign refuses when it can't.
import { test } from "node:test";
import assert from "node:assert/strict";
import { certificateRow, installOnTv, run, sendApp } from "./appletv.js";
import { appleTv } from "../core/appletv.js";

const TV = { id: "tv1", name: "Office", udid: "U" };
const app = { name: "Fusion", bundleId: "com.a.fusion", version: "1.0", url: "https://x/tv.ipa" };

function fake(state) {
  const calls = [], asked = [], opened = [];
  const native = { call: async (method, params) => {
    calls.push(method);
    if (method === "signing.status") return { identity: { name: "Mine" } };
    if (method === "appletv.profile") {
      assert.deepEqual(params, { id: "tv1", bundleId: "com.a.fusion" });
      return { state };
    }
    if (method === "appletv.sign") {
      if (state !== "ok") throw new Error("no_tv_profile: No tvOS profile for Office: sign in with a free Apple ID, or add an App Store Connect API key.");
      return { path: "/signed.ipa", bundleId: "com.a.fusion", expires: null };
    }
    return { ok: true };
  } };
  const deps = {
    native, tvs: appleTv(native),
    library: async (method) => { calls.push(`library.${method}`); return { file: "new.ipa" }; },
    storage: { getItem: () => null, setItem: () => {} },
    alert: async (o) => { asked.push(o); return { index: 0 }; },
    openAccount: async () => opened.push(true),
  };
  return { deps, calls, asked, opened };
}

// B829d
test("no key: the alert says the iPhone's profile can't list an Apple TV and offers to import a tvOS profile", async () => {
  const f = fake("no_key"), opened = [];
  f.deps.alert = async (o) => { f.asked.push(o); return { index: o.buttons.indexOf("Import tvOS Profile") }; };
  f.deps.openSigning = async () => opened.push("signing");
  assert.equal(await sendApp(TV, app, undefined, f.deps), null);
  assert.equal(f.asked[0].message, "Your iPhone's profile can't list an Apple TV. You can import a separate tvOS profile "
    + "that lists Office, or add an App Store Connect API key from your certificate's account to make one.");
  assert.deepEqual(f.asked[0].buttons, ["Add Key", "Import tvOS Profile", "Cancel"]);
  assert.deepEqual(opened, ["signing"]);
});

// B829d: B829a signs other apps with an explicit App ID's profile, unless it is a free Apple ID's (pinned)
test("the Certificate row says 'only' just for a profile that signs no other app", () => {
  const row = (appId, pinned) => certificateRow([{ name: "Seller", appId, pinned, expired: false, tvs: [{ id: "tv1" }] }], "tv1", {}).subtitle;
  assert.equal(row("com.other.app", false), "Seller");
  assert.equal(row("*", false), "Seller");
  assert.equal(row("com.a.*", false), "Seller, for com.a.* only");
  assert.equal(row("com.a", true), "Seller, for com.a only");
});

test("no key: nothing downloads; Add Key opens the account", async () => {
  const f = fake("no_key"), steps = [];
  assert.equal(await sendApp(TV, app, (s) => steps.push(s), f.deps), null);
  assert.ok(!f.calls.includes("library.add"), "downloaded first");
  assert.ok(!f.calls.includes("appletv.sign"));
  assert.equal(f.asked[0].cancel, 2);
  assert.equal(steps.at(-1), null); // the HUD is gone before the question
  assert.equal(f.opened.length, 1);
});

test("Cancel stays where it was", async () => {
  const f = fake("no_key");
  f.deps.alert = async () => ({ index: 2 });
  assert.equal(await sendApp(TV, app, undefined, f.deps), null);
  assert.equal(f.opened.length, 0);
});

test("a key from another team than the certificate is said as such", async () => {
  const f = fake("wrong_team");
  assert.equal(await sendApp(TV, app, undefined, f.deps), null);
  assert.ok(!f.calls.includes("library.add"));
  assert.match(f.asked[0].message, /different developer account/);
  assert.deepEqual(f.asked[0].buttons, ["Change Key", "Import Certificate", "Cancel"]);
});

// B783
test("a revoked or mistyped key is said before the download, in plain words", async () => {
  const f = fake("bad_key");
  assert.equal(await sendApp(TV, app, undefined, f.deps), null);
  assert.ok(!f.calls.includes("library.add"), "downloaded first");
  assert.ok(!f.calls.includes("appletv.sign"));
  assert.match(f.asked[0].message, /Apple didn't accept your App Store Connect API key/);
  assert.match(f.asked[0].message, /lists Office/);
  assert.deepEqual(f.asked[0].buttons, ["Change Key", "Import Certificate", "Cancel"]);
  assert.equal(f.opened.length, 1);
});

test("a key, or a kept or imported tvOS profile that fits, goes straight through", async () => {
  const f = fake("ok");
  assert.ok(await sendApp(TV, app, undefined, f.deps));
  assert.deepEqual(f.calls.filter((c) => c.startsWith("appletv.") || c.startsWith("library.")),
    ["appletv.profile", "library.add", "appletv.sign", "appletv.install", "appletv.remind"]);
  assert.equal(f.asked.length, 0);
});

test("a re-sign nobody asked for only fails, so the other apps are still tried", async () => {
  const f = fake("no_key");
  await assert.rejects(sendApp(TV, app, undefined, { ...f.deps, quiet: true }), /profile/);
  assert.equal(f.asked.length, 0);
});

// B828: a tap on Install. The bridge's appletv.apps (the only call here that reaches the TV) answers only when told to.
function tap(state, { tvs = [TV], answers = [] } = {}) {
  const log = [];
  let answerApps;
  const native = { call: async (method) => {
    log.push(method);
    const answer = method === "appletv.apps" ? await new Promise((r) => { answerApps = r; })
      : { "appletv.list": { tvs }, "appletv.profile": { state }, "signing.status": { identity: { name: "Mine" } },
        "appletv.sign": { path: "/signed.ipa", bundleId: "com.a.fusion" } }[method] ?? {};
    log.push(`${method} answered`);
    return answer;
  } };
  const deps = {
    native, tvs: appleTv(native),
    library: async () => ({ file: "new.ipa" }),
    storage: { getItem: () => null, setItem: () => {} },
    alert: async (o) => { log.push(`alert ${o.title}`); return answers.shift() ?? { index: o.cancel ?? 0 }; },
  };
  const open = () => { log.push("hud"); return { set() {}, hide: () => log.push("hide"), done: () => log.push("done") }; };
  const done = installOnTv(app, deps, (tv, apps, word, send) => run(tv, apps, word, send, open));
  return { log, done, answer: (apps) => answerApps({ apps }) };
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const times = (log, what) => log.filter((l) => l === what).length;

test("Install with no profile to be had: the HUD at once, then the alert, without reaching the TV", async () => {
  const t = tap("no_key");
  await settle();
  assert.equal(t.log[0], "hud", "nothing on screen until the bridge answered");
  assert.ok(!t.log.includes("appletv.apps"), "the TV was reached first");
  const alert = t.log.indexOf("alert Apple TV Needs a Profile");
  assert.ok(alert > 0, "no alert");
  assert.equal(t.log[alert - 1], "hide"); // nothing over the alert
  assert.equal(times(t.log, "appletv.profile"), 1);
  await t.done;
});

test("Install with several TVs: the HUD is gone under the question, and back once one is chosen", async () => {
  const t = tap("no_key", { tvs: [TV, { id: "tv2", name: "Den" }], answers: [{ index: 0 }] });
  await settle();
  const ask = t.log.indexOf("alert Install Fusion");
  assert.equal(t.log[ask - 1], "hide");
  assert.equal(t.log[ask + 1], "hud");
  await t.done;
});

test("Install: the HUD stays while the TV is slow, and the profile is asked once", async () => {
  const t = tap("ok");
  await settle();
  assert.equal(t.log[0], "hud");
  assert.equal(t.log.at(-1), "appletv.apps");
  assert.ok(!t.log.includes("hide"));
  t.answer([]);
  await t.done;
  assert.equal(times(t.log, "appletv.profile"), 1);
  assert.ok(t.log.includes("appletv.install"));
  assert.equal(t.log.at(-1), "done");
});

test("Install of the version the TV has: the HUD is gone under Up to Date", async () => {
  const t = tap("ok");
  await settle();
  t.answer([{ bundleID: "com.a.fusion", version: "1.0" }]);
  await t.done;
  assert.equal(t.log.at(-2), "hide");
  assert.equal(t.log.at(-1), "alert Fusion Is Up to Date");
});

test("the HUD run ends without saying Installed", async () => {
  const f = fake("no_key"), hud = [];
  await run(TV, [app], "Installed", (t, a, step) => sendApp(t, a, step, f.deps),
    () => ({ set() {}, hide: () => hud.push("hide"), done: () => hud.push("done") }));
  assert.deepEqual(hud, ["hide"]);
});
