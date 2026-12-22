// F597: which added sources offer their removal (screens/emptysources.js), and the catalog's count behind it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { offerRemoval, offerEmptyRemoval, emptyListAlert } from "./emptysources.js";
import { createCatalog } from "../core/catalog.js";
import { SELF_APT_URI } from "../core/essential.js";

const KEY = "deb:https://jb.example/:./";
const source = { key: KEY, uri: "https://jb.example/", name: "JB Repo" };

function setup({ usable = 0, status = { error: null }, record = source, on = true, answer = 1, mode = "sideload", device = "none" } = {}) {
  const asked = [], removed = [], told = [], stored = new Map();
  const deps = {
    mode,
    removed: (k) => told.push(k),
    cat: { ensure: async () => {}, status: () => status, liteUsable: async () => usable },
    backend: { sources: async () => (record ? [record] : []), removeSource: async (k) => removed.push(k) },
    prefs: { deviceType: () => device, sourceFilters: { isOn: () => on } },
    alert: async (opts) => { asked.push(opts); return { index: answer }; },
    storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
  };
  return { deps, asked, removed, told };
}

test("nothing usable: one alert, Remove removes the source", async () => {
  const s = setup();
  assert.equal(await offerRemoval(source, s.deps), "removed");
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.asked[0].buttons, ["Keep", "Remove"]);
  assert.deepEqual(s.removed, [KEY]);
  assert.deepEqual(s.told, [KEY]);
});

test("Keep removes nothing and is remembered for that source", async () => {
  const s = setup({ answer: 0 });
  assert.equal(await offerRemoval(source, s.deps), "kept");
  assert.equal(await offerRemoval(source, s.deps), null);
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.removed, []);
});

for (const [name, opts, saved] of [
  ["some packages usable", { usable: 3 }],
  ["the load failed", { status: { error: "HTTP 404" } }],
  ["not loaded", { status: null }],
  ["the refresh failed", { record: { ...source, error: "Not Responding" } }],
  ["removed meanwhile", { record: null }],
  ["App Tweaks Only off (another filter emptied it)", { on: false }],
  ["the jailbreak build", { mode: "jailbreak", device: "rootless" }],
  ["an app source", {}, { key: "alt:https://a.example/apps.json" }],
  ["a GitHub releases source", {}, { key: "deb:https://github.com/o/r:./", uri: "https://github.com/o/r" }],
]) {
  test(`no alert: ${name}`, async () => {
    const s = setup(opts);
    assert.equal(await offerRemoval(saved ?? source, s.deps), null);
    assert.equal(s.asked.length, 0);
    assert.deepEqual(s.removed, []);
  });
}

test("it waits for the load to end before judging", async () => {
  const s = setup();
  let land;
  s.deps.cat.ensure = () => new Promise((r) => { land = r; });
  const done = offerRemoval(source, s.deps);
  await new Promise((r) => setImmediate(r));
  assert.equal(s.asked.length, 0);
  land();
  assert.equal(await done, "removed");
});

test("liteUsable: jailbreak tweaks count 0; hidden sections take nothing off, Source Filters do (B704)", () => {
  const stanza = (id, arch, depends) => `Package: ${id}\nName: ${id}\nVersion: 1\nArchitecture: ${arch}\nSection: Tweaks\nDepends: ${depends}\n`;
  const c = createCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" });
  c.setTweakKnown({ worked: ["com.x.app", "com.x.old"] });
  c.load(KEY, stanza("com.x.old", "iphoneos-arm", "mobilesubstrate"), "https://jb.example/", "iphoneos-arm64", { tweaks: true });
  c.setFilters({}, { lite: true });
  assert.equal(c.liteUsable(KEY), 0);
  c.load(KEY, stanza("com.x.app", "iphoneos-arm64", "mobilesubstrate"), "https://jb.example/", "iphoneos-arm64", { tweaks: true });
  c.setFilters({ [KEY]: { unknown: true } }, { lite: true });
  c.setHidden(["Tweaks"]);
  assert.equal(c.sections(KEY).total, 0);
  assert.equal(c.liteUsable(KEY), 0); // B704: Hide Unknown emptied it, as the badge says
  c.setFilters({}, { lite: true });
  c.setFilters({ [KEY]: { unknown: false, old: false } }, { lite: true });
  assert.equal(c.liteUsable(KEY), 1); // hidden sections still take nothing off
});

// ---- F598: the sources already in the list ------------------------------------------------------------------

const apt = (n, extra = {}) => ({ key: `deb:https://r${n}.example/:./`, uri: `https://r${n}.example/`, name: `Repo ${n}`, ...extra });
const app = (n, extra = {}) => ({ key: `alt:https://a${n}.example/apps.json`, kind: "altstore",
  uri: `https://a${n}.example/apps.json`, name: `Apps ${n}`, updated: 1, count: 0, error: null, ...extra });

function listSetup(list, { usable = {}, statuses = {}, listed = {}, older = {}, off = [], answer = 1, mode = "sideload", device = "none", online = true } = {}) {
  const asked = [], removed = [], told = [], stored = new Map();
  let records = [...list];
  const deps = {
    mode,
    online: () => online,
    removed: (k) => told.push(...k),
    cat: { ensure: async () => {}, status: (k) => (k in statuses ? statuses[k] : { error: null }), liteUsable: async (k) => usable[k] ?? 0,
      sections: async (k) => ({ total: listed[k] ?? list.find((x) => x.key === k)?.count ?? 0, ...(older[k] ? { older: older[k] } : {}) }) },
    backend: { sources: async () => records, removeSource: async (k) => { removed.push(k); records = records.filter((s) => s.key !== k); } },
    prefs: { deviceType: () => device, sourceFilters: { isOn: (k) => !off.includes(k) } },
    alert: async (opts) => { asked.push(opts); return { index: answer }; },
    storage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
  };
  return { deps, asked, removed, told };
}

test("several at once: one alert names three and counts the rest, Remove takes them all", async () => {
  const list = [apt(1), app(1), apt(2), app(2), apt(3)];
  const s = listSetup(list);
  assert.equal(await offerEmptyRemoval(s.deps), "removed");
  assert.equal(s.asked.length, 1);
  assert.equal(s.asked[0].message, "Nothing in Repo 1, Apps 1, Repo 2 and 2 more works in Lite.");
  assert.deepEqual(s.asked[0].buttons, ["Keep", "Remove"]);
  assert.deepEqual(s.removed, list.map((x) => x.key));
  assert.deepEqual(s.told, s.removed);
});

test("the alert's words for one and two sources", () => {
  assert.equal(emptyListAlert([apt(1)]).title, "Repo 1");
  assert.equal(emptyListAlert([apt(1), apt(2)]).message, "Nothing in Repo 1 and Repo 2 works in Lite.");
});

test("Keep removes nothing, is not asked again, and a source found empty later is offered then", async () => {
  const list = [apt(1), app(1)];
  const s = listSetup(list, { answer: 0 });
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  assert.equal(await offerEmptyRemoval(s.deps), null);
  assert.equal(await offerRemoval(list[0], s.deps), null);
  assert.equal(s.asked.length, 1);
  assert.deepEqual(s.removed, []);
  list.push(app(2));
  s.deps.backend.sources = async () => list;
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  assert.equal(s.asked[1].title, "Apps 2");
});

test("Keep in Add Source's offer is shared with the list's", async () => {
  const s = listSetup([apt(1)], { answer: 0 });
  assert.equal(await offerRemoval(apt(1), s.deps), "kept");
  assert.equal(await offerEmptyRemoval(s.deps), null);
  assert.equal(s.asked.length, 1);
});

for (const [name, record, opts] of [
  ["a Tweak Source with something usable", apt(1), { usable: { [apt(1).key]: 2 } }],
  ["an app source with apps", app(1, { count: 4 }), {}],
  ["a refresh that failed", apt(1, { error: "Not Responding" }), {}],
  ["an app source that failed", app(1, { error: "HTTP 404" }), {}],
  ["the catalog load failed", apt(1), { statuses: { [apt(1).key]: { error: "HTTP 500" } } }],
  ["an app source whose catalog load failed", app(1), { statuses: { [app(1).key]: { error: "HTTP 500" } } }],
  ["a Tweak Source still loading", apt(1), { statuses: { [apt(1).key]: null } }],
  ["an app source never loaded", app(1, { updated: null, count: null }), {}],
  ["an encrypted source", app(1, { count: null, unsupported: "encrypted" }), {}],
  ["offline", apt(1), { online: false }],
  ["App Tweaks Only off", apt(1), { off: [apt(1).key] }],
  ["a built-in source", app(1, { builtin: true }), {}],
  ["iFizBox's own tweak repo", apt(1, { uri: SELF_APT_URI }), {}],
  ["the jailbreak build", apt(1), { mode: "jailbreak", device: "rootless" }],
  ["the jailbreak build, app source", app(1), { mode: "jailbreak", device: "rootless" }],
  ["the website", app(1), { mode: "site" }],
]) {
  test(`the list offers nothing: ${name}`, async () => {
    const s = listSetup([record], opts);
    assert.equal(await offerEmptyRemoval(s.deps), null);
    assert.equal(s.asked.length, 0);
    assert.deepEqual(s.removed, []);
  });
}

test("not asked once the list is left or a load starts while it judges", async () => {
  const s = listSetup([apt(1)]);
  let shown = true;
  s.deps.cat.ensure = async () => { shown = false; };
  assert.equal(await offerEmptyRemoval({ ...s.deps, still: () => shown }), null);
  assert.equal(s.asked.length, 0);
});

test("two runs ending together make one alert", async () => {
  const s = listSetup([apt(1)]);
  await Promise.all([offerEmptyRemoval(s.deps), offerEmptyRemoval(s.deps)]);
  assert.equal(s.asked.length, 1);
});

test("real catalog: Newest Copy Only, other filters, hidden sections and a hidden-by-apps source are not empty", async () => {
  const stanza = (id, version, arch, extra = "") =>
    `Package: ${id}\nName: ${id}\nVersion: ${version}\nArchitecture: ${arch}\nSection: Tweaks\nDepends: mobilesubstrate\n${extra}\n`;
  const older = apt(1), newer = apt(2), otherApps = apt(3), jb = apt(4);
  const c = createCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" });
  // Works in an app the user doesn't have: the list hides such a source (tweakHidden), yet it is not empty.
  c.setTweakKnown({ worked: ["com.x.app", "com.x.other"] });
  const put = (s, text) => c.load(s.key, text, s.uri, "iphoneos-arm64", { tweaks: true });
  put(older, stanza("com.x.app", "1", "iphoneos-arm64", "Tag: cydia::commercial\n"));
  put(newer, stanza("com.x.app", "2", "iphoneos-arm64"));
  put(otherApps, stanza("com.x.other", "1", "iphoneos-arm64"));
  put(jb, stanza("com.x.system", "1", "iphoneos-arm"));
  c.setFilters({ "*": { dupes: true }, [older.key]: { paid: true } }, { lite: true });
  c.setHidden(["Tweaks"]);
  const s = listSetup([older, newer, otherApps, jb], { answer: 0 });
  s.deps.cat = { ensure: async () => {}, status: () => ({ error: null }), liteUsable: async (k) => c.liteUsable(k) };
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  // the jailbreak one, hidden or not, and (B704) the one Hide Paid emptied: its badge shows 0 too
  assert.match(s.asked[0].message, /Repo 1.*Repo 4|Repo 4.*Repo 1/);
});

// ---- B700: GitHub sources, and an app source whose page lists nothing though its file has apps -----------------

const ghTweak = (extra = {}) => ({ key: "deb:https://github.com/o/r:./", uri: "https://github.com/o/r", name: "Fouad's Repo", github: { user: "o", repo: "r" }, ...extra });

test("B700: a GitHub Tweak Source with nothing usable is offered", async () => {
  const s = listSetup([ghTweak()], { answer: 0 });
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  assert.equal(s.asked[0].title, "Fouad's Repo");
});

test("B700: a GitHub app source whose file has apps but whose page lists none is offered", async () => {
  const gh = app(1, { uri: "https://raw.githubusercontent.com/o/r/main/apps.json", count: 7 });
  const s = listSetup([gh], { answer: 0, listed: { [gh.key]: 0 } });
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  assert.equal(s.asked[0].title, "Apps 1");
});

test("B700: an app source the page lists apps for, or Newest Copy Only emptied, is not offered", async () => {
  const a = app(1, { count: 7 }), b = app(2, { count: 7 });
  const s = listSetup([a, b], { listed: { [a.key]: 3 }, older: { [b.key]: 4 } });
  assert.equal(await offerEmptyRemoval(s.deps), null);
});

// B704: a Tweak Source whose tweaks can't run on this phone (Works on My Phone) shows 0 and "jailbreak source", so it is offered.
test("B704: a Tweak Source showing 0 because Works on My Phone drops its tweaks is offered", async () => {
  const stanza = (id) => `Package: ${id}\nName: ${id}\nVersion: 1\nArchitecture: iphoneos-arm64\nSection: Tweaks\nDepends: firmware (>= 8.0), firmware (<< 14.0)\n`;
  const jb = apt(9);
  const c = createCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" });
  c.setTweakKnown({ worked: ["com.x.old"] });
  c.load(jb.key, stanza("com.x.old"), jb.uri, "iphoneos-arm64", { tweaks: true });
  c.setFilters({}, { lite: true });
  assert.equal(c.sections(jb.key).total, 0); // what the Sources badge shows
  const s = listSetup([jb], { answer: 0 });
  s.deps.cat = { ensure: async () => {}, status: () => ({ error: null }), liteUsable: async (k) => c.liteUsable(k) };
  assert.equal(await offerEmptyRemoval(s.deps), "kept");
  assert.equal(s.asked[0].title, "Repo 9");
});
