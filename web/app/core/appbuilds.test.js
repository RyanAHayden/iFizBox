// B514b: one version with several IPAs asks which: Install, Custom Install, Download IPA, Downgrade and Change
// Installed Version. A new build number or a tvOS IPA is no choice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameBuilds, buildLabels, versionBuildLabels, pickBuild, uniqueVersions, WHICH_BUILD_TITLE } from "./appbuilds.js";
import { createAppQueue, appJob } from "./appqueue.js";
import { installRows, appPageAction, appPageCustom, installWhichButtons, installWhichVersion } from "../screens/altstore.js";
import { jbModifyQueue } from "../screens/browse.js";

const v = (version, file, more = {}) => ({ version, buildVersion: null, downloadURL: `https://s/${file}`, size: null, ...more });
const VERSIONS = [
  v("8.5.11", "Infuse.ipa", { size: 1000 }),
  v("8.5.11", "Infuse-Pro%20Mod.ipa", { size: 2000 }),
  v("8.5.11", "Infuse-tv.ipa", { platform: "tvos" }),
  v("8.0", "old-a.ipa"),
  v("8.0", "old-b.ipa"),
];
const pkg = { key: "alt:k", row: { id: "com.x.a", name: "A" }, stanza: { kind: "ipa", ipa: { bundleIdentifier: "com.x.a", name: "A",
  sourceUrl: "https://s/", versions: VERSIONS } } };
const storeWith = (version) => async () => ({ all: async () => (version ? [{ id: "com.x.a", version }] : []) });
// answers each sheet by the next label (or -1), keeping what was asked
const sheets = (...labels) => {
  const seen = [];
  const ask = async (o) => { seen.push(o); const l = labels.shift(); return l == null ? -1 : o.buttons.indexOf(l); };
  return { ask, seen };
};

test("builds: same version and build number, another download URL; never tvOS", () => {
  assert.deepEqual(sameBuilds(VERSIONS, VERSIONS[0]), [VERSIONS[0], VERSIONS[1]]);
  const numbered = [v("1", "a.ipa", { buildVersion: "2" }), v("1", "b.ipa", { buildVersion: "1" })];
  assert.deepEqual(sameBuilds(numbered, numbered[0]), [numbered[0]]);
  const twice = [v("1", "a.ipa"), v("1", "a.ipa")];
  assert.equal(sameBuilds(twice, twice[0]).length, 1);
  assert.deepEqual(sameBuilds(VERSIONS, VERSIONS[2]), sameBuilds(VERSIONS, VERSIONS[0])); // tvOS entry stands for the first iOS build
});

test("labels: what differs in the names; alike names told apart by size, folder, server, else a number", () => {
  assert.deepEqual(buildLabels([VERSIONS[0], VERSIONS[1]]), ["Standard", "Pro Mod"]);
  const same = (url, size = null) => ({ downloadURL: url, size });
  assert.deepEqual(buildLabels([same("https://s/1/a.ipa", 2048), same("https://s/2/a.ipa", 4096)]), ["a.ipa · 2 kB", "a.ipa · 4 kB"]);
  assert.deepEqual(buildLabels([same("https://s/one/a.ipa"), same("https://s/two/a.ipa")]), ["a.ipa · one", "a.ipa · two"]);
  assert.deepEqual(buildLabels([same("https://s/a.ipa"), same("https://t/a.ipa")]), ["a.ipa · s", "a.ipa · t"]);
  assert.deepEqual(buildLabels([same("https://s/get?id=1"), same("https://s/get?id=2")]), ["get (1)", "get (2)"]);
});

// F649b: the real names, from neroghas/ytkace-altstore-source
const ytk = (tweak, more = {}) => v("21.51.1", `v${tweak}/YTKACE_${tweak}_YouTube_21.51.1.ipa`, { minOSVersion: "17.0", ...more });
const YTKACE = [ytk("1.3.2"), ytk("1.3.1"), ytk("1.3.0")];
// four builds of one Infuse version that differ in more than a number
const INFUSE = ["Infuse.ipa", "Infuse-Pro.ipa", "Infuse-NoPlugins.ipa", "Infuse-Pro-NoPlugins.ipa"].map((f) => v("8.5.11", f));

test("a tweak's older versions are no choice: the newest is installed, and each row is named", async () => {
  const never = async () => assert.fail("no sheet");
  for (const list of [YTKACE, [...YTKACE].reverse()]) assert.equal(await pickBuild(list, list[0], never), YTKACE[0]);
  assert.deepEqual([...versionBuildLabels(YTKACE).values()], ["YTKACE 1.3.2", "YTKACE 1.3.1", "YTKACE 1.3.0"]);
  assert.equal(installRows(YTKACE[0], "https://s/", () => {}, () => {}, null, "YouTube",
    { jailbreak: false, site: false, builds: sameBuilds(YTKACE, YTKACE[0]) }).rows.at(-1).subtitle?.includes("builds"), false);
  // the newest one this iOS runs
  const raised = [ytk("1.10.0", { minOSVersion: "18.0" }), ytk("1.9.0"), ytk("1.3.0")];
  assert.equal(await pickBuild(raised, raised[0], never, undefined, { ios: "17.0" }), raised[1]);
  assert.equal(await pickBuild(raised, raised[0], never, undefined, { ios: "18.0" }), raised[0]);
});

test("Infuse's four builds, and numbers that are the iOS, still ask", async () => {
  let buttons;
  assert.equal(await pickBuild(INFUSE, INFUSE[0], async (o) => { buttons = o.buttons; return 1; }), INFUSE[1]);
  assert.equal(buttons.length, 4);
  const ios = [v("1", "App_iOS_15.0.ipa"), v("1", "App_iOS_16.0.ipa")];
  const t = sheets();
  assert.equal(await pickBuild(ios, ios[0], t.ask), null);
  assert.equal(t.seen.length, 1);
});

test("pickBuild asks only for a choice; Cancel is null", async () => {
  const one = [v("1", "a.ipa")];
  assert.equal(await pickBuild(one, one[0], async () => assert.fail("no sheet")), one[0]);
  const s = sheets("Pro Mod");
  assert.equal(await pickBuild(VERSIONS, VERSIONS[0], s.ask), VERSIONS[1]);
  assert.equal(s.seen[0].title, WHICH_BUILD_TITLE);
  assert.equal(await pickBuild(VERSIONS, VERSIONS[0], async () => -1), null);
  assert.deepEqual(uniqueVersions(VERSIONS).map((x) => x.version), ["8.5.11", "8.0"]);
});

test("appJob's url takes that build", () => {
  const j = appJob(pkg, { url: VERSIONS[1].downloadURL });
  assert.equal(j.url, VERSIONS[1].downloadURL);
  assert.equal(j.size, 2000);
});

const base = (q, s, installed = null) => ({ queue: q, mode: "sideload", ready: async () => true, store: storeWith(installed), ask: s.ask,
  signedOf: async () => null, warn: async () => "install", add: (j, o) => o.queue.add(j), iv: null });

test("Install queues the picked build; Cancel queues nothing", async () => {
  const q = createAppQueue();
  assert.equal(await appPageAction(pkg, null, base(q, sheets())), true);
  assert.equal(q.size, 0);
  await appPageAction(pkg, null, base(q, sheets("Pro Mod")));
  assert.equal(q.get("com.x.a").url, VERSIONS[1].downloadURL);
});

test("A Version History row's build is queued as it is", async () => {
  const q = createAppQueue();
  const s = sheets();
  await appPageAction(pkg, null, { ...base(q, s), version: "8.0", url: VERSIONS[4].downloadURL });
  assert.equal(q.get("com.x.a").url, VERSIONS[4].downloadURL);
  assert.equal(s.seen.length, 0);
});

test("Downgrade lists the version once, then asks which build", async () => {
  const q = createAppQueue();
  const s = sheets("Downgrade", "8.0", "b");
  await appPageAction(pkg, null, base(q, s, "8.5.11"));
  assert.deepEqual(s.seen[1].buttons, ["8.0"]);
  assert.equal(q.get("com.x.a").url, VERSIONS[4].downloadURL);
});

test("Change Installed Version lists each version once, then asks which build", async () => {
  assert.deepEqual(installWhichButtons(pkg.stanza.ipa, "8.5.11").buttons, ["8.5.11 (Installed)", "8.0"]);
  const q = createAppQueue();
  const s = sheets("8.0", "b");
  await installWhichVersion(pkg.stanza.ipa, pkg, null, { installed: "8.5.11", mode: "sideload", ios: null, ask: s.ask,
    queueVersion: (x) => appPageAction(pkg, null, { ...base(q, s, "8.5.11"), version: x.version }) });
  assert.equal(q.get("com.x.a").url, VERSIONS[4].downloadURL);
});

test("The install rows ask on Install, Custom Install and Download IPA, and take the pick", async () => {
  const got = [];
  const s = sheets("Pro Mod", "Pro Mod", "Pro Mod", null);
  const { rows } = installRows(VERSIONS[0], "https://s/", (u) => got.push(["download", u]), () => {}, null, "A",
    { custom: true, customize: (o) => got.push(["custom", o.url]), jailbreak: false, site: false, ask: s.ask,
      sign: (o) => got.push(["install", o.url, o.size]), builds: sameBuilds(VERSIONS, VERSIONS[0]) });
  assert.equal(rows.at(-1).subtitle, "2 builds");
  for (const r of rows) { r.onClick(); await new Promise((done) => setImmediate(done)); }
  const url = VERSIONS[1].downloadURL;
  assert.deepEqual(got, [["install", url, 2000], ["custom", url], ["download", url]]);
  rows[0].onClick();
  await new Promise((done) => setImmediate(done));
  assert.equal(got.length, 3);
});

test("Custom Install queues the build its row picked", async () => {
  const q = createAppQueue();
  const custom = async (o) => { o.queue({ edits: {} }); };
  await appPageCustom(pkg, null, { url: VERSIONS[1].downloadURL, name: "A" },
    { queue: q, add: (j, o) => o.queue.add(j), mode: "sideload", store: storeWith(null), custom });
  assert.equal(q.get("com.x.a").url, VERSIONS[1].downloadURL);
});

test("The jailbreak app's install asks which build too", async () => {
  const q = createAppQueue();
  await jbModifyQueue(pkg, null, { queue: q, ask: sheets("b").ask, store: storeWith(null) }).install(VERSIONS[3]);
  assert.equal(q.get("com.x.a").url, VERSIONS[4].downloadURL);
});
