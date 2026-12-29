// B800: LiveContainer needs a development profile (get-task-allow): the sideload app warns before it signs it with any
// other, before anything downloads.
import test from "node:test";
import assert from "node:assert/strict";
import { installOnDevice, forgetRoute } from "./route.js";
import { installProfileKind } from "../core/signing.js";
import { liveContainerReady, resignApp } from "../screens/queue.js";

const LC = "com.kdt.livecontainer";

function shell(kind, { free = false, ascKey = null } = {}) {
  const calls = [];
  return { calls, call: async (m) => {
    calls.push(m);
    if (m === "signing.status") return { identity: { name: "C", profile: { team: "TEAM123456", appId: "TEAM123456.*", wildcard: true, kind, free } } };
    if (m === "asc.key.info") return ascKey;
    if (m === "signing.install") return { bundleId: LC };
    return {};
  } };
}
const page = () => ({ set: () => {}, hide: () => {}, done: () => {}, finish: () => {}, fail: () => {}, onCancel: () => {},
  page: { raw: () => {}, step: () => {}, help: () => {}, close: () => {} } });

// one install through the app's direct route; `answer`: the alert's button
async function run(native, { bundleId = LC, answer = 0 } = {}) {
  forgetRoute();
  const alerts = [];
  const huds = [];
  const ok = await installOnDevice({ url: "https://example.com/a.ipa", name: "App", bundleId },
    { native, hud: (t) => { huds.push(t); return page(); }, later: () => {}, follow: () => {},
      alert: async (a) => { alerts.push(a); return { index: answer }; } });
  return { ok, alerts, huds, installs: native.calls.filter((m) => m === "signing.install").length };
}

test("Development installs with no alert; another app under Ad Hoc or Enterprise too", async () => {
  for (const [kind, bundleId] of [["Development", LC], ["Ad Hoc", "com.example.app"], ["Enterprise", "com.example.app"],
    ["Ad Hoc", "com.kdt.livecontainerX"]]) {
    const r = await run(shell(kind), { bundleId });
    assert.deepEqual(r.alerts, [], `${kind} ${bundleId}`);
    assert.equal(r.installs, 1, `${kind} ${bundleId}`);
  }
});

test("Install Anyway goes on; the team-suffixed ID is LiveContainer too", async () => {
  const r = await run(shell("Ad Hoc"), { bundleId: `${LC}.TEAM123456`, answer: 1 });
  assert.equal(r.alerts.length, 1);
  assert.equal(r.installs, 1);
});

test("the profile it would get: a free Apple ID's is Development, a developer key makes Ad Hoc ones", async () => {
  const free = await run(shell("Ad Hoc", { free: true }));
  assert.deepEqual(free.alerts, []);
  const keyed = await run(shell("Development", { ascKey: { keyId: "K", issuerId: "I" } }));
  assert.equal(keyed.alerts.length, 1);
  assert.match(keyed.alerts[0].message, /an Ad Hoc profile/);
  assert.equal(installProfileKind({ kind: "Development" }, { keep: false, ascKey: true }), "Development");
});

test("Confirm and Re-sign ask too, before the run or signing.resign", async () => {
  const alerts = [];
  const alert = async (a) => { alerts.push(a); return { index: 0 }; };
  const native = shell("Enterprise");
  assert.equal(await liveContainerReady([{ id: "com.example.app" }], { native, alert }), true);
  assert.equal(alerts.length, 0);
  assert.equal(await liveContainerReady([{ id: "com.example.app" }, { id: LC }], { native, alert }), false);
  assert.equal(alerts.length, 1);
  const sc = { localSigning: () => true };
  assert.equal(await resignApp({ id: `${LC}.TEAM123456`, mode: "resign", url: null }, { sc, native, alert }), false);
  assert.equal(alerts.length, 2);
  assert.ok(!native.calls.includes("signing.resign"));
});

test("Ad Hoc and Enterprise: one alert before anything downloads; Cancel installs nothing", async () => {
  for (const kind of ["Ad Hoc", "Enterprise"]) {
    const r = await run(shell(kind));
    assert.equal(r.alerts.length, 1, kind);
    assert.deepEqual(r.alerts[0].buttons, ["Cancel", "Install Anyway"]);
    assert.match(r.alerts[0].message, /development certificate, such as a free Apple ID's/);
    assert.equal(r.ok, false);
    assert.equal(r.installs, 0);
    assert.deepEqual(r.huds, []);
  }
});
