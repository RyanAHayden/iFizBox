// F612d: a tvOS build never goes to the iPhone's queue; Install on an app's page or row picks an Apple TV.
import test from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "./catalog.js";
import { appJob, libraryJob, savedResignJob, withInstalledId } from "./appqueue.js";
import { HOLD, holdActions, installedIdOf, savedIpa, saveInstalledIpa } from "./myipas.js";
import { ipaDetailRows, queueLibraryInstall, signMany } from "../screens/myipas.js";
import { tvBuilds } from "./appbuilds.js";
import { phoneBuilds } from "./ipainfo.js";
import { installOnTv, readState, writeState } from "../screens/appletv.js";
import { installHold, installTap, rowMenuItems, rowSwipeAction, tvInstall } from "../screens/browse.js";
import { format } from "../router.js";

const ver = (version, file, platform) => ({ version, downloadURL: `https://cdn.example/${file}.ipa`, ...(platform ? { platform } : {}) });
const app = (bundle, name, versions) => ({ name, bundleIdentifier: bundle, versions });

const catalog = createCatalog();
catalog.loadAlt("alt:https://x.example/repo.json", { name: "TV", apps: [
  app("com.fusion.tv", "Fusion (tvOS)", [ver("1.0", "fusion", "tvOS")]),
  app("com.stremio.pal", "Stremio", [ver("2.1", "s-tv", "tvOS"), ver("2.1", "s-ios")]),
  app("com.example.phone", "Phone App", [ver("1.0", "phone")]),
] }, "18.0");
const pkg = (id) => catalog.package(id);
const versions = (id) => catalog.history(id).versions;

test("the queue takes no job for a tvOS build: not by default, by version or picked by its URL", () => {
  assert.equal(appJob(pkg("com.fusion.tv")), null);
  assert.equal(appJob(pkg("com.fusion.tv"), { version: "1.0", url: "https://cdn.example/fusion.ipa" }), null);
  assert.equal(appJob(pkg("com.stremio.pal")).url, "https://cdn.example/s-ios.ipa");
  // a mixed app's stanza holds the iPhone's builds only: asked for the TV's, it still gives the iPhone's
  assert.equal(appJob(pkg("com.stremio.pal"), { url: "https://cdn.example/s-tv.ipa" }).url, "https://cdn.example/s-ios.ipa");
  assert.equal(appJob(pkg("com.example.phone")).url, "https://cdn.example/phone.ipa");
});

test("a row marked tvOS by its newest IPA: a sibling build stays the iPhone's, older unread versions don't", () => {
  const url = (f) => `https://cdn.example/${f}.ipa`;
  const read = { [url("a")]: { platform: "tvos" } };
  const of = (versions) => phoneBuilds(versions, true, (u) => read[u] ?? null).map((v) => v.downloadURL);
  assert.deepEqual(of([ver("2.0", "a"), ver("2.0", "b")]), [url("b")]);
  assert.deepEqual(of([ver("2.0", "a"), ver("1.9", "c")]), []);
});

test("what an app has for Apple TV", () => {
  assert.deepEqual([tvBuilds(versions("com.fusion.tv")).only, tvBuilds(versions("com.stremio.pal")).only], [true, false]);
  assert.equal(tvBuilds(versions("com.stremio.pal")).newest.downloadURL, "https://cdn.example/s-tv.ipa");
  assert.equal(tvBuilds(versions("com.example.phone")).newest, null);
});

test("a tvOS app's row offers Install, for an Apple TV, never a queue job or a swipe", () => {
  const row = pkg("com.fusion.tv").row;
  assert.equal(rowMenuItems(row, { apps: true, job: null })[0].kind, "tv");
  assert.equal(rowSwipeAction(row, { apps: true, job: null }), null);
  assert.ok(!rowMenuItems(row, { jbApps: true, job: null }).some((i) => i.kind === "queue" || i.kind === "tv"));
});

test("the page's Install, tapped or held, picks an Apple TV for a tvOS app and never opens the iPhone's options", async () => {
  const route = { tab: "home", path: ["browse", "package:com.fusion.tv"] };
  const pages = new Map([[format(route), { id: "com.fusion.tv", pkg: pkg("com.fusion.tv"), history: catalog.history("com.fusion.tv"), body: { isConnected: true } }]]);
  const sent = [];
  const opts = { pages, mode: "sideload", tv: async (p) => sent.push(p.row.id), options: async () => assert.fail("iPhone options") };
  assert.equal(await installTap(route, null, opts), "tv");
  assert.equal(await installHold(route, null, opts), "tv");
  assert.deepEqual(sent, ["com.fusion.tv", "com.fusion.tv"]);
});

test("a mixed app's Install on Apple TV sends its tvOS version", async () => {
  const got = [];
  await tvInstall(pkg("com.stremio.pal"), catalog.history("com.stremio.pal"), null, { install: async (a) => got.push(a) });
  assert.deepEqual(got, [{ name: "Stremio", bundleId: "com.stremio.pal", version: "2.1",
    row: { id: "com.stremio.pal", key: "alt:https://x.example/repo.json" } }]);
});

// B773: a tvOS IPA kept in My IPAs (the shell says platform "tvos") offers the Apple TV, never the iPhone.
const tvIpa = { file: "Stremio.ipa", name: "Stremio", bundleId: "com.stremio.pal", version: "2.1", size: 5, platform: "tvos" };
const phoneIpa = { file: "Phone.ipa", name: "Phone App", bundleId: "com.example.phone", version: "1.0", size: 5 };

test("My IPAs: a tvOS IPA makes no queue job, an iPhone one does", async () => {
  assert.equal(libraryJob(tvIpa), null);
  assert.equal(libraryJob(phoneIpa).library, "Phone.ipa");
});

test("My IPAs: Install on a tvOS IPA picks an Apple TV for that file and queues nothing", async () => {
  const added = [], sent = [];
  const deps = { add: (j) => added.push(j.library), reachable: async () => true, installed: {}, shared: {}, versionOf: async () => null,
    tv: async (app) => sent.push(app) };
  await queueLibraryInstall(tvIpa, deps);
  await queueLibraryInstall(phoneIpa, deps);
  assert.deepEqual(added, ["Phone.ipa"]);
  assert.deepEqual(sent, [{ name: "Stremio", bundleId: "com.stremio.pal", version: "2.1", file: "Stremio.ipa" }]);
});

test("My IPAs: Sign (n) without a connection sends the tvOS IPA to the Apple TV, and signs only the iPhone one", async () => {
  const sent = [], signed = [];
  await signMany([tvIpa, phoneIpa], { isSite: false, reachable: async () => false, confirm: async () => true,
    hudFor: () => null, tv: async (app) => sent.push(app.file), install: async (a) => { signed.push(a.file); return "installed"; } });
  assert.deepEqual([sent, signed], [["Stremio.ipa"], ["Phone.ipa"]]);
});

test("My IPAs: a tvOS IPA can't be signed for the iPhone, and is never the iPhone's installed app", () => {
  assert.deepEqual(holdActions(tvIpa), [HOLD.INSTALL, HOLD.DELETE]);
  assert.deepEqual(holdActions(phoneIpa), [HOLD.INSTALL, HOLD.SIGN, HOLD.SAVE, HOLD.DELETE]);
  assert.equal(installedIdOf(tvIpa), null);
  assert.equal(installedIdOf(phoneIpa), "com.example.phone");
});

test("My IPAs: a tvOS IPA's Works On says tvOS, not iOS", () => {
  const text = (e) => JSON.stringify(ipaDetailRows(e, { sideload: true }).info.find((r) => r.key === "worksOn"));
  assert.match(text({ ...tvIpa, minimumOS: "18.5" }), /tvOS 18\.5 or later/);
  assert.match(text({ ...phoneIpa, minimumOS: "15.0" }), /iOS 15\.0 or later/);
});

test("a Re-sign or an upgrade never takes its saved IPA or Sign Options from a tvOS file", () => {
  const tv = { ...tvIpa, options: { name: "TV name", bundleId: "com.me.stremio" } };
  const phone = { ...tvIpa, file: "Stremio phone.ipa", platform: undefined };
  const resign = { mode: "resign", id: "com.stremio.pal", installed: "2.1" };
  assert.equal(savedResignJob(resign, [tv, phone], { match: (es) => es[0] }).library, "Stremio phone.ipa");
  const up = withInstalledId({ id: "com.stremio.pal", url: "https://cdn.example/x.ipa", installed: "2.0" },
    { signed: [{ bundleId: "com.me.stremio", originalBundleId: "com.stremio.pal" }], saved: [tv] });
  assert.equal(up.options.name, null);
});

// B776: the tvOS and the iPhone IPA of one app and version: the iPhone's install keeps its own copy and Sign Options.
test("a Custom Install of the iPhone build saves its own IPA beside a tvOS one of the same app and version", async () => {
  const iphone = { ...tvIpa, file: "Stremio phone.ipa", platform: undefined };
  assert.equal(savedIpa([tvIpa, iphone], { bundleId: "com.stremio.pal", version: "2.1" })?.file, "Stremio phone.ipa");
  const calls = [];
  const call = async (m, p) => {
    calls.push([m, p.file ?? p.url ?? null]);
    if (m === "library.list") return { ipas: [tvIpa] };
    if (m === "library.add") return { file: iphone.file, ipas: [tvIpa, iphone] };
    return { ...iphone, options: p };
  };
  const url = "https://cdn.example/s-ios.ipa";
  const r = await saveInstalledIpa({ url, bundleId: "com.stremio.pal", version: "2.1", edits: { name: "Mine" } }, { call });
  assert.equal(r.added, true);
  assert.deepEqual(calls, [["library.list", null], ["library.add", url], ["library.options", "Stremio phone.ipa"]]);
});

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};
const DEN = { id: "tv1", name: "Den" }, BED = { id: "tv2", name: "Bedroom" };
const wanted = { name: "Fusion", bundleId: "com.fusion.tv", version: "1.0", url: "https://cdn.example/fusion.ipa" };

function fake({ tvs = [DEN], answers = [], onTv = [], signedAs = "com.fusion.tv" } = {}) {
  const calls = [], asked = [];
  const deps = {
    storage: memory(),
    native: { call: async () => ({ identity: {} }) },
    library: async () => ({ file: "f.ipa" }),
    alert: async (o) => { asked.push(o); return answers.shift() ?? { index: 1 }; },
    go: (href) => calls.push(["go", href]),
    tvs: {
      list: async () => tvs,
      apps: async () => onTv,
      sign: async () => ({ path: "/s.ipa", bundleId: signedAs, version: "1.0" }),
      install: async (id) => calls.push(["install", id]),
    },
  };
  const hud = async (tv, [a], done, send) => send(tv, a, () => {});
  return { calls, asked, deps, run: (a = wanted) => installOnTv(a, deps, hud) };
}

test("no Apple TV paired: offers to pair one", async () => {
  const f = fake({ tvs: [], answers: [{ index: 0 }] });
  await f.run();
  assert.equal(f.asked[0].title, "No Apple TV Paired");
  assert.equal(f.calls[0][0], "go");
});

test("one TV is used at once; several are asked, and Cancel sends nothing", async () => {
  const one = fake();
  await one.run();
  assert.deepEqual(one.calls, [["install", "tv1"]]);
  assert.equal(one.asked.length, 0);
  const two = fake({ tvs: [DEN, BED], answers: [{ index: 1 }] });
  await two.run();
  assert.deepEqual(two.asked[0].buttons, ["Den", "Bedroom", "Cancel"]);
  assert.deepEqual(two.calls, [["install", "tv2"]]);
  const no = fake({ tvs: [DEN, BED], answers: [{ index: 2 }] });
  await no.run();
  assert.deepEqual(no.calls, []);
});

test("the version the TV already has isn't sent again", async () => {
  const f = fake({ onTv: [{ bundleID: "com.fusion.tv", version: "1.0" }] });
  writeState((s) => { s.installs.tv1 = { "com.fusion.tv": { originalBundleId: "com.fusion.tv" } }; }, f.deps.storage);
  await f.run();
  assert.match(f.asked[0].title, /Up to Date/);
  assert.deepEqual(f.calls, []);
});

test("an app signed under the App Store YouTube's ID asks first; under another ID it doesn't", async () => {
  const yt = { ...wanted, name: "YouTube+", bundleId: "com.google.ios.youtube" };
  const no = fake({ signedAs: "com.google.ios.youtube", answers: [{ index: 1 }] });
  await no.run(yt);
  assert.equal(no.asked[0].title, "YouTube Is on This Apple TV");
  assert.deepEqual(no.calls, []);
  const yes = fake({ signedAs: "com.google.ios.youtube", answers: [{ index: 0 }] });
  await yes.run(yt);
  assert.deepEqual(yes.calls, [["install", "tv1"]]);
  assert.ok(readState(yes.deps.storage).installs.tv1["com.google.ios.youtube"]);
  const free = fake({ signedAs: "com.google.ios.youtube.TEAM123456" });
  await free.run(yt);
  assert.equal(free.asked.length, 0);
});
