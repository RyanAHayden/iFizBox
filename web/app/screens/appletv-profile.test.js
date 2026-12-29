// B775: a paid certificate with no tvOS profile to be had is said before anything downloads. The bridge is faked as the
// app answers: appletv.profile says whether one can be had, and appletv.sign refuses when it can't.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, sendApp } from "./appletv.js";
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

test("no key: nothing downloads; the alert says the certificate is fine and Add Key opens the account", async () => {
  const f = fake("no_key"), steps = [];
  assert.equal(await sendApp(TV, app, (s) => steps.push(s), f.deps), null);
  assert.ok(!f.calls.includes("library.add"), "downloaded first");
  assert.ok(!f.calls.includes("appletv.sign"));
  assert.match(f.asked[0].message, /certificate is fine/);
  assert.match(f.asked[0].message, /lists Office/);
  assert.match(f.asked[0].message, /App Store Connect API key from the same developer account/);
  assert.deepEqual(f.asked[0].buttons, ["Add Key", "Import Certificate", "Cancel"]);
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

test("the HUD run ends without saying Installed", async () => {
  const f = fake("no_key"), hud = [];
  await run(TV, [app], "Installed", (t, a, step) => sendApp(t, a, step, f.deps),
    () => ({ set() {}, hide: () => hud.push("hide"), done: () => hud.push("done") }));
  assert.deepEqual(hud, ["hide"]);
});
