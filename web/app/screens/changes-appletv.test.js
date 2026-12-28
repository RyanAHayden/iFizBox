// F612e: Changes' group per Apple TV, and the re-sign of TV apps that runs by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { autoResign, dueToResign, needsSignIn, readState, resignFooter, run, tvUpgrades, writeState } from "./appletv.js";
import { itemsOf } from "./changes.js";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const SOON = "2026-12-29T12:00:00Z";
const LATER = "2027-01-03T12:00:00Z";

const rows = [
  { id: "stremio", bundle: "com.stremio.tv", name: "Stremio", version: "2.2.0", tvos: true, tv: "2.2.0" },
  { id: "kodi", bundle: "org.xbmc.kodi-tvos", name: "Kodi", version: "21.2", tvos: true, tv: "21.2" },
];
const state = {
  tvs: [{ id: "a", name: "Den" }, { id: "b", name: "Bedroom" }],
  apps: {
    a: [{ bundleID: "com.stremio.tv", version: "2.1.2" }],
    b: [{ bundleID: "com.stremio.tv", version: "2.2.0" }, { bundleID: "org.xbmc.kodi-tvos", version: "21.1" }],
  },
  installs: {},
  updates: {},
};

test("each Apple TV with updates is a group, ignored ids left out", () => {
  const got = tvUpgrades(state, rows);
  assert.deepEqual(got.map((t) => [t.name, t.rows.map((r) => [r.id, r.short, r.change])]), [
    ["Den", [["stremio", "2.1.2 installed on Den", "upgrade"]]],
    ["Bedroom", [["kodi", "21.1 installed on Bedroom", "upgrade"]]],
  ]);
  assert.deepEqual(tvUpgrades(state, rows, ["stremio"]).map((t) => t.name), ["Bedroom"]);
});

test("Changes lists the TVs' groups ahead of the iPhone's, searched, and not again under a day", () => {
  const tv = tvUpgrades(state, rows);
  const groups = [{ day: "2026-12-28", rows: [{ id: "stremio", name: "Stremio" }] }];
  const resign = [{ id: "phone", name: "Phone App", change: "resign" }];
  const headers = (opts) => itemsOf(groups, "en", { available: [], ignored: [] }, { now: NOW, resign, tv, ...opts })
    .map((i) => i.header ?? i.id);
  assert.deepEqual(headers({}), ["Den (Apple TV)", "stremio", "Bedroom (Apple TV)", "kodi", "Needs Re-sign", "phone"]);
  assert.deepEqual(headers({ query: "kodi" }), ["Bedroom (Apple TV)", "kodi"]);
});

const app = (bundleID, expires, extra = {}) => [bundleID, { name: bundleID, originalBundleId: bundleID, version: "1", expires,
  file: `${bundleID}.ipa`, ...extra }];

test("due: on the TV, expired or inside the window, and not tried in the last day", () => {
  const installs = Object.fromEntries([app("soon", SOON), app("gone", "2026-12-01T00:00:00Z"), app("later", LATER),
    app("deleted", SOON), app("tried", SOON, { triedAt: NOW - 3600000 }), app("undated", null)]);
  const apps = ["soon", "gone", "later", "tried", "undated"].map((bundleID) => ({ bundleID }));
  assert.deepEqual(dueToResign(apps, installs, 2, NOW).map(([b]) => b), ["soon", "gone"]);
});

function setup({ installs = [app("one", SOON)], reachable = true, expires = LATER, status = { identity: {} } } = {}) {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  writeState((s) => { s.tvs = [{ id: "a", name: "Den" }]; s.installs = { a: Object.fromEntries(installs) }; }, storage);
  const calls = [];
  const deps = {
    storage,
    native: { call: async () => status },
    library: async () => ({ ipas: installs.map(([, r]) => ({ file: r.file })) }),
    session: async () => null,
    signIn: async () => false,
    alert: async () => ({ index: 1 }),
    tvs: {
      apps: async () => {
        calls.push("apps");
        if (!reachable) throw new Error("not_found: not on this Wi-Fi");
        return installs.map(([bundleID]) => ({ bundleID, version: "1" }));
      },
      sign: async (id, { file }) => {
        calls.push(`sign ${file}`);
        return { path: "p", bundleId: file.replace(".ipa", ""), expires };
      },
      install: async () => { calls.push("install"); },
    },
  };
  return { deps, calls, storage };
}
const opts = { days: 2, now: NOW };

test("what is about to expire is signed and installed again on a TV in reach", async () => {
  const { deps, calls, storage } = setup();
  assert.equal(await autoResign(deps, opts), 1);
  assert.deepEqual(calls, ["apps", "sign one.ipa", "install"]);
  assert.equal(readState(storage).installs.a.one.expires, LATER);
});

test("nothing due: the TV isn't asked; out of reach: nothing is signed", async () => {
  const fresh = setup({ installs: [app("one", LATER)] });
  assert.equal(await autoResign(fresh.deps, opts), 0);
  assert.deepEqual(fresh.calls, []);
  const away = setup({ reachable: false });
  assert.equal(await autoResign(away.deps, opts), 0);
  assert.deepEqual(away.calls, ["apps"]);
});

test("a free Apple ID that needs its sign-in signs nothing and opens nothing", async () => {
  const { deps, calls } = setup({ status: { identity: { profile: { free: true } } } });
  deps.signIn = async () => false;
  assert.equal(await autoResign(deps, opts), 0);
  assert.deepEqual(calls, ["apps"]);
});

test("a signature that stays inside the window isn't made over and over", async () => {
  const { deps, calls } = setup({ expires: SOON });
  assert.equal(await autoResign(deps, opts), 1);
  assert.equal(await autoResign(deps, opts), 0);
  assert.equal(calls.filter((c) => c === "install").length, 1);
});

test("B779: a signature no longer than the reminder window is made again a day later", async () => {
  const day = 86400000;
  const week = new Date(NOW + 7 * day).toISOString(); // a free Apple ID's signature, the reminder at 7 days
  const { deps, calls } = setup({ installs: [app("one", week)], expires: week });
  const at = (now) => autoResign(deps, { days: 7, now });
  assert.equal(await at(NOW), 1);
  assert.equal(await at(NOW + day / 2), 0);
  assert.equal(await at(NOW + day), 1);
  assert.equal(calls.filter((c) => c === "install").length, 2);
});

test("B779: an app an earlier version marked as tried for good is re-signed again", async () => {
  const { deps } = setup({ installs: [app("one", SOON, { tried: SOON })] });
  assert.equal(await autoResign(deps, opts), 1);
});

test("with the IPA gone, only the same version is downloaded: never an update by itself", async () => {
  for (const [listed, want] of [[["2", "1"], ["https://x/1.ipa"]], [["2"], []]]) {
    const { deps } = setup({ installs: [app("one", SOON, { id: "one" })] });
    const added = [];
    deps.library = async (method, params) => {
      if (method === "add") added.push(params.url);
      return method === "add" ? { file: "one.ipa" } : { ipas: [] };
    };
    deps.history = async () => ({ versions: listed.map((v) => ({ version: v, platform: "tvos", downloadURL: `https://x/${v}.ipa` })) });
    assert.equal(await autoResign(deps, opts), want.length);
    assert.deepEqual(added, want);
  }
});

test("a signed-out free Apple ID is said under Re-sign Apps Now", async () => {
  const free = { call: async () => ({ identity: { profile: { free: true } } }) };
  assert.equal(await needsSignIn(free, async () => null), true);
  assert.equal(await needsSignIn(free, async () => ({})), false);
  assert.equal(await needsSignIn({ call: async () => ({ identity: {} }) }, async () => null), false);
  assert.match(resignFooter(true), /sign in/);
});

test("one app's failure leaves the others", async () => {
  const { deps, calls } = setup({ installs: [app("bad", SOON), app("good", SOON)] });
  const sign = deps.tvs.sign;
  deps.tvs.sign = async (id, what) => { if (what.file === "bad.ipa") throw new Error("no"); return sign(id, what); };
  assert.equal(await autoResign(deps, opts), 1);
  assert.equal(calls.filter((c) => c === "install").length, 1);
});

test("F627: a TV out of reach leaves notifications asking for iFizBox to be opened", async () => {
  const { deps, calls } = setup({ reachable: false, installs: [app("one", LATER)] });
  const sent = [];
  deps.tvs.remind = async (notes) => sent.push(notes);
  assert.equal(await autoResign(deps, opts), 0);
  assert.deepEqual(calls, []);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].length > 0);
  assert.equal(sent[0][0].url, "#/home/appletv/a");
  assert.match(sent[0][0].body, /^one stops opening on Den /);
});

test("F627: a re-sign moves the notifications to the new expiry; a failure to schedule doesn't stop it", async () => {
  const { deps } = setup();
  const sent = [];
  deps.tvs.remind = async (notes) => { sent.push(notes); throw new Error("no"); };
  assert.equal(await autoResign(deps, opts), 1);
  assert.ok(sent.at(-1).every((n) => n.at > Date.parse("2026-12-31T00:00:00Z")));
  assert.match(resignFooter(false, true), /notification/);
  assert.doesNotMatch(resignFooter(false), /notification/);
});

test("the user's run waits for the app being re-signed, and the rest is left to a later time", async () => {
  const { deps, calls } = setup({ installs: [app("one", SOON), app("two", SOON)] });
  let release;
  const gate = new Promise((r) => { release = r; });
  deps.tvs.install = async () => { calls.push("install"); await gate; };
  const auto = autoResign(deps, opts);
  while (!calls.includes("install")) await new Promise((r) => setTimeout(r, 0));
  const said = [];
  const hud = { set: (t) => said.push(t), hide: () => {}, done: (t) => said.push(t) };
  const sent = [];
  const mine = run({ id: "a" }, [{ name: "Mine" }], "Done", async (_, a) => { sent.push(a.name); return {}; }, () => hud);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(sent, []);
  release();
  assert.equal(await auto, 1);
  await mine;
  assert.deepEqual(sent, ["Mine"]);
});
