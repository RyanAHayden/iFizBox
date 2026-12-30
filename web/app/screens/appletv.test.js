// F612c: the Apple TV pages' own logic: what they list, the install run and the pairing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appSubtitle, errorWords, expiryText, HOME_SUBTITLE, installedOn, modelName, openApp, pairingLost, pairTv, readState,
  resignable, resignOf, sendApp, tileSubtitle, writeState, certificateRow, deviceIdSection, ownSigns } from "./appletv.js";
import { appleTv } from "../core/appletv.js";
import { appleTvRow, nav } from "./home.js";
import { lazyFor } from "../router.js";
import { KEYS } from "../core/storagekeys.js";

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
const rows = [
  { id: "stremio", bundle: "com.stremio.tv", name: "Stremio", version: "2.2.0", tvos: true, tv: "2.2.0" },
  { id: "kodi", bundle: "org.xbmc.kodi-tvos", name: "Kodi", version: "21.2", tvos: true, tv: "21.2" },
  { id: "phone", bundle: "com.example.phone", name: "Phone App", version: "1.0" },
];
const NOW = Date.parse("2026-12-28T12:00:00Z");

test("Installed lists what iFizBox installed or a source has for Apple TV, with updates and expiry", () => {
  const list = installedOn([
    { bundleID: "com.stremio.tv.TEAM", name: "Stremio", version: "2.1.2" },
    { bundleID: "org.xbmc.kodi-tvos", name: "Kodi", version: "21.2" },
    { bundleID: "com.example.phone", name: "Phone App", version: "1.0" },
    { bundleID: "com.netflix.Netflix", name: "Netflix", version: "9" },
  ], { "com.stremio.tv.TEAM": { originalBundleId: "com.stremio.tv", expires: "2027-01-03T13:00:00Z" } }, rows);
  assert.deepEqual(list.map((a) => [a.name, a.update]), [["Kodi", false], ["Stremio", true]]);
  assert.equal(appSubtitle(list[0], NOW), "21.2");
  assert.equal(appSubtitle(list[1], NOW), "2.1.2 → 2.2.0");
  assert.equal(appSubtitle({ ...list[1], update: false }, NOW), "2.1.2 · expires in 6 days");
});

test("expiry, model names, error words and Home's line", () => {
  assert.equal(expiryText("2026-12-29T13:00:00Z", NOW), "expires in 1 day");
  assert.equal(expiryText("2026-12-28T20:00:00Z", NOW), "expires today");
  assert.equal(expiryText("2026-12-01T00:00:00Z", NOW), "expired");
  assert.equal(expiryText(null, NOW), "");
  assert.equal(modelName("AppleTV14,1"), "Apple TV 4K");
  assert.equal(modelName("AppleTV99,9"), "AppleTV99,9");
  assert.equal(modelName(""), "Apple TV");
  assert.equal(errorWords(new Error("not_found: Den isn't on this Wi-Fi. Wake it and try again")), "Den isn't on this Wi-Fi. Wake it and try again.");
  const storage = memory();
  assert.equal(tileSubtitle(readState(storage)), HOME_SUBTITLE);
  writeState((s) => { s.tvs = [{ id: "a", name: "Den" }, { id: "b", name: "Bedroom" }]; s.updates = { a: 2, gone: 5 }; }, storage);
  assert.equal(tileSubtitle(readState(storage)), "Den, Bedroom · 2 updates");
  storage.setItem(KEYS.appleTv, "not json");
  assert.deepEqual(readState(storage).tvs, []);
});

// B781: a rejection as native/bridge.js makes it: the shell's "code: text" split into error.code and the message
const failing = (code, message) => appleTv({ call: async () => { throw Object.assign(new Error(message), { code }); } });

test("a connection that fails is a plain sentence, never the socket's error", async () => {
  for (const [code, message] of [
    ["connect_failed", 'Socket(Custom { kind: UnexpectedEof, error: "early eof" }) (1)'], // what the office TV gave
    ["connect_failed", "no address for tv.local."],
    ["apps_failed", 'Socket(Os { code: 54, kind: ConnectionReset, message: "Connection reset by peer" }) (1)']]) {
    const e = await failing(code, message).apps("tv1").catch((x) => x);
    assert.equal(errorWords(e), "Couldn't connect to the Apple TV. Wake it, check it's on this Wi-Fi and try again.");
    assert.equal(pairingLost(e), false);
  }
});

test("a pairing the TV no longer accepts says to pair again", async () => {
  const e = await failing("pairing_rejected", "Den no longer knows this iPhone: pair it again").apps("tv1").catch((x) => x);
  assert.equal(errorWords(e), "Den no longer knows this iPhone: pair it again.");
  assert.equal(pairingLost(e), true);
});

test("the pages hang under Home and load their module first", () => {
  assert.deepEqual(lazyFor({ tab: "home", path: ["appletv", "pair"] }), ["appletv"]);
  assert.equal(nav({ tab: "home", path: ["appletv"] }).title, "Apple TV");
  assert.equal(nav({ tab: "home", path: ["appletv", "pair"] }).title, "Pair Apple TV");
});

const TV = { id: "tv1", name: "Den", udid: "U" };

function fakeDeps({ status = { identity: { name: "Mine" } }, files = [] } = {}) {
  const calls = [];
  return {
    calls,
    storage: memory(),
    native: { call: async () => status },
    library: async (method, params, onEvent) => {
      calls.push([`library.${method}`, params]);
      if (method === "list") return { ipas: files.map((file) => ({ file })) };
      if (method === "add") {
        onEvent?.({ phase: "downloading", progress: 0.5 });
        return { file: "new.ipa" };
      }
      return {};
    },
    history: async () => ({ versions: [{ version: "3", downloadURL: "https://x/ios.ipa" },
      { version: "2.2.0", platform: "tvos", downloadURL: "https://x/tv.ipa" }] }),
    session: async () => null,
    signIn: async () => false,
    tvs: {
      sign: async (id, what, onStep) => {
        calls.push(["sign", id, what]);
        onStep("sign", 0.5);
        return { path: "/signed.ipa", bundleId: "com.stremio.tv", originalBundleId: "com.stremio.tv", name: "Stremio",
          version: "2.2.0", expires: "2027-01-04T00:00:00Z" };
      },
      install: async (id, path, onStep) => {
        calls.push(["install", id, path]);
        onStep("upload", 0.25);
        onStep("install", 1);
      },
    },
  };
}
const app = { name: "Stremio", bundleId: "com.stremio.tv", version: "2.2.0", row: { id: "stremio", key: "k" } };

test("Re-sign leaves out an app deleted from the TV; the tile is the sideload build's only", () => {
  const installs = { a: { name: "A" }, gone: { name: "Gone" } };
  assert.deepEqual(resignable([{ bundleID: "a" }], installs).map((x) => x.name), ["A"]);
  assert.equal(appleTvRow("jailbreak"), null);
  assert.equal(appleTvRow("site"), null);
});

test("an update downloads the tvOS build, signs, installs and remembers it, keeping the old IPA", async () => {
  const deps = fakeDeps();
  writeState((s) => { s.installs.tv1 = { "com.stremio.tv": { file: "old.ipa" } }; }, deps.storage);
  const steps = [];
  const record = await sendApp(TV, app, (t) => steps.push(t), deps);
  assert.deepEqual(deps.calls, [
    ["library.add", { url: "https://x/tv.ipa" }],
    ["sign", "tv1", { file: "new.ipa" }],
    ["install", "tv1", "/signed.ipa"],
  ]);
  assert.ok(steps.includes("Signing Stremio 50%"));
  assert.ok(steps.includes("Sending to Den 25%"));
  assert.ok(steps.includes("Installing 100%"));
  assert.equal(record.file, "new.ipa");
  const state = readState(deps.storage);
  assert.equal(state.installs.tv1["com.stremio.tv"].expires, "2027-01-04T00:00:00Z");
  assert.deepEqual(state.apps.tv1, [{ bundleID: "com.stremio.tv", name: "Stremio", version: "2.2.0" }]);
});

test("a re-sign signs from the IPA still in My IPAs", async () => {
  const deps = fakeDeps({ files: ["kept.ipa"] });
  await sendApp(TV, resignOf("com.stremio.tv", { name: "Stremio", version: "2.2.0", file: "kept.ipa" }), undefined, deps);
  assert.deepEqual(deps.calls.map((c) => c[0]), ["library.list", "sign", "install"]);
});

test("no signing identity says where to set it up; a closed free Apple ID sign-in installs nothing", async () => {
  await assert.rejects(sendApp(TV, app, undefined, fakeDeps({ status: {} })), /Settings > Signing/);
  const deps = fakeDeps({ status: { identity: { profile: { free: true } } } });
  assert.equal(await sendApp(TV, app, undefined, deps), null);
  assert.deepEqual(deps.calls, []);
});

test("F626: the TV's own certificate signs with no iPhone certificate, Apple ID sign-in or profile question", async () => {
  for (const status of [{}, { identity: { profile: { free: true } } }, { identity: { name: "Mine" } }]) {
    const deps = fakeDeps({ status });
    deps.tvs.profile = async () => ({ state: "ok", own: true });
    deps.session = deps.signIn = deps.alert = async () => assert.fail("asked");
    await sendApp(TV, app, undefined, deps);
    assert.deepEqual(deps.calls[1], ["sign", "tv1", { file: "new.ipa" }]);
  }
});

test("F634: every profile alert offers Import Certificate, which opens Installation & Signing and installs nothing", async () => {
  for (const state of ["no_key", "wrong_team", "bad_key"]) {
    for (const [tap, opened] of [["Add Key", ["account"]], ["Change Key", ["account"]], ["Import Certificate", ["signing"]], ["Cancel", []]]) {
      const deps = fakeDeps();
      deps.tvs.profile = appleTv({ call: async () => ({ state }) }).profile;
      const went = [], asked = [];
      deps.openAccount = async () => went.push("account");
      deps.openSigning = async () => went.push("signing");
      const first = state === "no_key" ? "Add Key" : "Change Key";
      if (/Key$/.test(tap) && tap !== first) continue;
      const second = state === "no_key" ? "Import tvOS Profile" : "Import Certificate"; // B829d
      deps.alert = async (o) => {
        asked.push(o);
        return { index: o.buttons.indexOf(tap === "Import Certificate" ? second : tap) };
      };
      assert.equal(await sendApp(TV, app, undefined, deps), null);
      assert.deepEqual(asked[0].buttons, [first, second, "Cancel"]);
      assert.equal(asked[0].buttons[asked[0].cancel], "Cancel");
      assert.deepEqual(went, opened);
      assert.deepEqual(deps.calls, []);
    }
  }
});

test("F626: the TV page says which certificate it uses and its Device ID; own certificates need no sign-in", async () => {
  const cert = { name: "Seller", expired: false, expires: "2027-12-01T00:00:00Z", tvs: [{ id: "tv1" }] };
  assert.deepEqual(certificateRow([cert], "tv1", {}), { label: "Certificate", cls: "tv-cert", subtitle: "Seller" });
  const one = { ...cert, appId: "com.a", pinned: true, expires: "2028-01-01T00:00:00Z" };
  assert.equal(certificateRow([one], "tv1", {}).subtitle, "Seller, for com.a only");
  assert.equal(certificateRow([one, { ...cert, appId: "*" }], "tv1", {}).subtitle, "Seller");
  assert.equal(certificateRow([], "tv1", { identity: { name: "Mine" } }).detail, "iPhone's");
  assert.equal(certificateRow([], "tv1", { identity: { profile: { free: true } } }).detail, "Free Apple ID");
  assert.equal(certificateRow([], "tv1", null).detail, "None");
  const section = deviceIdSection("ABC", () => {});
  assert.deepEqual(section.rows.map((r) => r.label), ["Device ID", "Copy Device ID"]);
  assert.equal(section.rows[0].subtitle, "ABC");
  const tvs = { profile: async (id, bundleId) => ({ state: "ok", own: bundleId === "a" }) };
  assert.equal(await ownSigns(tvs, "tv1", [{ bundleId: "a" }]), true);
  assert.equal(await ownSigns(tvs, "tv1", [{ bundleId: "a" }, { bundleId: "b" }]), false);
  assert.equal(await ownSigns(tvs, "tv1", []), false);
});

test("B817: a certificate's name and limit wrap instead of being cut off", () => {
  const cert = { name: "Seller", appId: "com.a.*", expired: false, tvs: [{ id: "tv1" }] };
  assert.equal(certificateRow([cert], "tv1", {}).cls, "tv-cert");
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  assert.match(css, /\.tv-cert \.cell-subtitle \{[^}]*white-space: normal/);
});

test("OPEN starts the app on the TV through the bridge; a refusal says why and how else to open it", async () => {
  const log = [];
  let fail = false;
  const native = { call: async (method, params) => {
    log.push([method, params]);
    if (fail) throw new Error("launch_failed: the Apple TV said no");
    return { ok: true };
  } };
  const deps = { tvs: appleTv(native), alert: async (o) => log.push(["alert", o.title, o.message]), hud: () => ({ hide: () => log.push(["hide"]) }) };
  const stremio = { bundleID: "com.stremio.tv.TEAM", name: "Stremio" };
  await openApp(TV, stremio, deps);
  assert.deepEqual(log, [["appletv.launch", { id: "tv1", bundleID: "com.stremio.tv.TEAM" }], ["hide"]]);
  fail = true;
  log.length = 0;
  await openApp(TV, stremio, deps);
  assert.deepEqual(log.at(-1), ["alert", "Stremio Didn't Open",
    "The Apple TV said no. You can still choose it on Den with the Apple TV Remote."]);
});

function pairing({ codes = [], answers = [] } = {}) {
  const log = [];
  let finish;
  const tvs = {
    pair: (id, onCode) => new Promise((resolve, reject) => {
      finish = { resolve, reject };
      queueMicrotask(onCode);
    }),
    code: async (c) => {
      log.push(["code", c]);
      finish.resolve({ id: "tv1", name: "Den" });
      return true;
    },
    cancelPair: async () => {
      log.push(["cancel"]);
      finish.reject(new Error("canceled: pairing stopped"));
    },
  };
  const alert = async (o) => {
    log.push(["alert", o.title, o.message]);
    return answers.shift() ?? { index: 0 };
  };
  return { tvs, alert, hud: () => ({ hide() {} }), log, codes };
}

test("pairing takes the TV's 6 digits, asking again for anything else", async () => {
  const p = pairing({ answers: [{ index: 1, value: "1234" }, { index: 1, value: "123 456" }] });
  assert.deepEqual(await pairTv({ id: "Den", name: "Den" }, p), { id: "tv1", name: "Den" });
  assert.deepEqual(p.log.filter((l) => l[0] !== "alert"), [["code", "123456"]]);
  assert.match(p.log[1][2], /6 digits/);
});

test("Cancel ends the pairing with no failure alert", async () => {
  const p = pairing({ answers: [{ index: 0 }] });
  assert.equal(await pairTv({ id: "Den", name: "Den" }, p), null);
  assert.deepEqual(p.log.map((l) => l[0]), ["alert", "cancel"]);
});
