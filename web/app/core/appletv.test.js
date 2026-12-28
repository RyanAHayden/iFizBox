import { test } from "node:test";
import assert from "node:assert/strict";
import { appleTv, tvCode, tvFreeProfile, tvFreeSign } from "./appletv.js";
import { DevPortal, decodeAny, encodePlist, utf8, b64decode } from "./gsa.js";

// A developer account as DevPortal talks to it: what each request's plist said is kept in `sent`.
function account({ devices = [], appIds = [], udids = ["TVUDID"] } = {}) {
  const sent = [];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>ProvisionedDevices</key><array>${udids.map((u) => `<string>${u}</string>`).join("")}</array></dict></plist>`;
  const answers = {
    listDevices: { devices }, addDevice: { device: {} }, listAppIds: { appIds }, addAppId: { appId: { appIdId: "NEW" } },
    downloadTeamProvisioningProfile: { provisioningProfile: { encodedProfile: utf8(xml) } },
  };
  const transport = async ({ url, body }) => {
    const action = /\/(\w+)\.action/.exec(url)[1];
    sent.push([action, decodeAny(body).value]);
    return { status: 200, body: utf8(encodePlist({ resultCode: 0, ...answers[action] })) };
  };
  const portal = new DevPortal({ transport, anisette: { get: async () => ({ headers: {} }) }, token: "t", adsid: "a" });
  return { portal, sent, xml };
}
const tv = { id: "1", name: "Den", udid: "TVUDID" };

test("a free Apple ID's tvOS profile: the TV is added as a tvOS device and the profile asked for tvOS", async () => {
  const a = account();
  const got = await tvFreeProfile({ portal: a.portal, teamId: "TEAM", tv, bundleId: "com.a.tv" });
  assert.equal(new TextDecoder().decode(b64decode(got)), a.xml);
  assert.deepEqual(a.sent.map(([action]) => action), ["listDevices", "addDevice", "listAppIds", "addAppId", "downloadTeamProvisioningProfile"]);
  for (const [action, body] of a.sent.filter(([x]) => x !== "listAppIds" && x !== "addAppId")) {
    assert.equal(body.DTDK_Platform, "tvos", action);
    assert.equal(body.subPlatform, "tvOS", action);
  }
  assert.equal(a.sent[1][1].deviceNumber, "TVUDID");
  assert.equal(a.sent[3][1].identifier, "com.a.tv.TEAM");
});

test("a registered TV and App ID are reused; a profile without the TV is refused", async () => {
  const known = { devices: [{ deviceNumber: "tvudid" }], appIds: [{ identifier: "com.a.tv.TEAM", appIdId: "OLD" }] };
  const a = account(known);
  await tvFreeProfile({ portal: a.portal, teamId: "TEAM", tv, bundleId: "com.a.tv" });
  assert.deepEqual(a.sent.map(([action]) => action), ["listDevices", "listAppIds", "downloadTeamProvisioningProfile"]);
  const b = account({ ...known, udids: ["OTHER"] });
  await assert.rejects(tvFreeProfile({ portal: b.portal, teamId: "TEAM", tv, bundleId: "com.a.tv" }), /doesn't list this Apple TV/);
});

// The shell's appletv.sign: names `missing` until it is handed extension profiles
function shell(missing) {
  const asked = [];
  const native = { call: async (_method, params) => {
    asked.push(params);
    return { path: `/${asked.length}.ipa`, missingExtensionAppIds: params.extensionProfiles ? [] : missing };
  } };
  return { tvs: appleTv(native), asked };
}

test("F621: each extension left out gets its App ID and a tvOS profile, and the app is signed again", async () => {
  const a = account();
  const s = shell(["com.a.tv.TEAM.TopShelf"]);
  const got = await tvFreeSign({ tvs: s.tvs, portal: a.portal, teamId: "TEAM", tv, what: { file: "a.ipa" }, bundleId: "com.a.tv" });
  assert.equal(got.path, "/2.ipa");
  assert.deepEqual(a.sent.filter(([x]) => x === "addAppId").map(([, body]) => body.identifier), ["com.a.tv.TEAM", "com.a.tv.TEAM.TopShelf"]);
  for (const [action, body] of a.sent.filter(([x]) => x === "downloadTeamProvisioningProfile")) assert.equal(body.DTDK_Platform, "tvos", action);
  const profile = s.asked[0].profile;
  assert.deepEqual(s.asked[1], { id: "1", file: "a.ipa", profile, extensionProfiles: [profile] });
});

test("F621: with no extension, or none Apple gives a profile for, the first signed copy stands", async () => {
  const none = shell([]);
  await tvFreeSign({ tvs: none.tvs, portal: account().portal, teamId: "TEAM", tv, what: { file: "a.ipa" }, bundleId: "com.a.tv" });
  assert.equal(none.asked.length, 1);

  const a = account();
  const add = a.portal.addAppId.bind(a.portal);
  a.portal.addAppId = async (team, id, name) => {
    if (id.endsWith(".TopShelf")) throw new Error("limit");
    return add(team, id, name);
  };
  const s = shell(["com.a.tv.TEAM.TopShelf"]), logged = [];
  const got = await tvFreeSign({ tvs: s.tvs, portal: a.portal, teamId: "TEAM", tv, what: { file: "a.ipa" }, bundleId: "com.a.tv", log: (l) => logged.push(l) });
  assert.equal(got.path, "/1.ipa");
  assert.equal(s.asked.length, 1);
  assert.match(logged[0], /No profile for com\.a\.tv\.TEAM\.TopShelf: limit/);
});

test("sign asks the app for a signed copy and reports its progress", async () => {
  const steps = [];
  let asked;
  const native = { call: async (method, params, emit) => { asked = [method, params]; emit({ step: "sign", done: 0.5 }); return { path: "/out.ipa" }; } };
  assert.deepEqual(await appleTv(native).sign("1", { file: "a.ipa", profile: "UA==" }, (s, d) => steps.push([s, d])), { path: "/out.ipa" });
  assert.deepEqual(asked, ["appletv.sign", { id: "1", file: "a.ipa", profile: "UA==" }]);
  assert.deepEqual(steps, [["sign", 0.5]]);
});

test("an Apple TV's code is 6 digits", () => {
  assert.equal(tvCode("123 456"), "123456");
  for (const no of ["1234", "1234567", "12345a", "", null]) assert.equal(tvCode(no), null, String(no));
});

test("pairing asks for the code when the TV shows it", async () => {
  const sent = [];
  const native = {
    call: async (method, params, emit) => {
      sent.push([method, params]);
      if (method === "appletv.pair") emit({ step: "code" });
      return method === "appletv.code" ? { ok: true } : { id: "tv" };
    },
  };
  const tv = appleTv(native);
  let asked = 0;
  assert.deepEqual(await tv.pair("tv", () => asked++), { id: "tv" });
  assert.equal(asked, 1);
  assert.equal(await tv.code("123456"), true);
  assert.deepEqual(sent, [["appletv.pair", { id: "tv" }], ["appletv.code", { code: "123456" }]]);
});

test("launch names the TV and the app as installed on it", async () => {
  let asked;
  const native = { call: async (method, params) => { asked = [method, params]; return { ok: true }; } };
  await appleTv(native).launch("tv", "com.a.tv.TEAM");
  assert.deepEqual(asked, ["appletv.launch", { id: "tv", bundleID: "com.a.tv.TEAM" }]);
});

test("install reports its steps", async () => {
  const steps = [];
  const native = { call: async (_m, _p, emit) => { emit({ step: "upload", done: 0.5 }); emit({ step: "install", done: 1 }); return { ok: true }; } };
  await appleTv(native).install("tv", "/a.ipa", (s, d) => steps.push([s, d]));
  assert.deepEqual(steps, [["upload", 0.5], ["install", 1]]);
});
