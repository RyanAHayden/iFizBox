// F344a: the sideload app's Tweak Sources. Its defaults are app-tweak sources only (GitHub repos whose releases carry
// the tweak's .deb), and a Tweak Source the Tweak Index found nothing in for the user's apps is left out of the list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  injectSourcesFrom, githubDefaultsFrom, loadTweakSources, tweakSourceVerdict, tweakIndexDone, usableTweak, askTweakIndex,
  shownTweakSources, TWEAK_SOURCES_FILE,
} from "./sources.js";
import { packIndexFile } from "./tweakindexfile.js";
import { indexSource } from "./tweakindex.js";
import { githubTweakRecord, isGithubSource } from "./github.js";
import { createCatalog, ALL, APP_TWEAKS } from "./catalog.js";

const raw = JSON.parse(readFileSync(new URL(`../${TWEAK_SOURCES_FILE}`, import.meta.url), "utf8"));

test("Lite's defaults are GitHub tweak repos only; the jailbroken defaults never get them", async () => {
  const lite = injectSourcesFrom(raw);
  assert.ok(lite.length >= 1);
  assert.ok(lite.every(isGithubSource), "no jailbreak APT repo (BigBoss, Havoc, Chariz) is a Lite default any more");
  assert.deepEqual(lite.map((s) => `${s.github.user}/${s.github.repo}`), raw.filter((s) => s.inject).map((s) => s.github));
  const jb = await loadTweakSources();
  assert.ok(jb.length && !jb.some(isGithubSource), "the jailbroken defaults stay APT repos");
  for (const name of ["Chariz", "Havoc"]) assert.ok(jb.some((s) => s.name === name), `${name} stays a jailbroken default`);
  // The old rootful repos (BigBoss, Telesphoreo at apt.saurik.com) are no default at all.
  assert.ok(!raw.some((s) => /bigboss|saurik/i.test(`${s.name} ${s.uri ?? ""}`)), "no BigBoss or Telesphoreo default");
});

test("a seeded GitHub default has the key and shape Add Source would save for that repo", async () => {
  const [rec] = githubDefaultsFrom([{ name: "YTLite", github: "dayanch96/YTLite", inject: true }]);
  const added = await githubTweakRecord({ user: "dayanch96", repo: "YTLite" }, { info: { name: "YTLite" }, releases: [] });
  assert.equal(rec.key, added.key);
  assert.equal(rec.uri, added.uri);
  assert.deepEqual(rec.github, added.github);
  assert.equal(rec.name, "YTLite");
  assert.deepEqual(githubDefaultsFrom([{ github: "no slash" }, { github: "a/.." }, { github: "-x/y" }, { github: 7 }, null]), []);
  assert.equal(githubDefaultsFrom([{ github: "a/b" }, { github: "a/b" }]).length, 1);
});

const done = (tweaks) => ({ enabled: true, known: true, refreshed: 1700000000, pending: 0, tweaks });
const yt = { package: "a", ok: true, bundles: ["com.google.ios.youtube"], anyApp: false, systemOnly: false };
const sb = { package: "b", ok: true, bundles: ["com.apple.springboard"], anyApp: false, systemOnly: true };
const any = { package: "c", ok: true, bundles: [], anyApp: true, systemOnly: false };
const bad = { package: "d", ok: false, bundles: ["com.google.ios.youtube"], anyApp: false };

test("verdict: a source is out only when the index checked all of it and nothing works in the user's apps", () => {
  assert.equal(tweakSourceVerdict(done([yt, sb]), ["com.google.ios.YouTube"]), true, "bundle IDs compare without case");
  assert.equal(tweakSourceVerdict(done([yt, sb, bad]), ["com.burbn.instagram"]), false);
  assert.equal(tweakSourceVerdict(done([sb, any]), []), true, "an every-app tweak works in any app");
  assert.equal(tweakSourceVerdict(done([]), ["x"]), false);
  // not known: nothing is hidden
  assert.equal(tweakSourceVerdict(null, ["x"]), null);
  assert.equal(tweakSourceVerdict({ enabled: false, tweaks: [] }, ["x"]), null);
  assert.equal(tweakSourceVerdict({ ...done([]), pending: 3 }, ["x"]), null, "still being read");
  assert.equal(tweakSourceVerdict({ ...done([]), refreshed: 0 }, ["x"]), null, "Packages not read yet");
  assert.equal(tweakSourceVerdict({ ...done([]), error: "HTTP 404" }, ["x"]), null, "a failed read");
  assert.equal(tweakIndexDone(done([])), true);
  // a paid tweak's guessed app counts (unverified), but an unverified every-app guess doesn't
  assert.equal(usableTweak({ ok: true, bundles: ["x.y"], unverified: true }, new Set(["x.y"])), true);
  assert.equal(usableTweak({ ok: true, bundles: [], anyApp: true, unverified: true }, new Set()), false);
});

test("askTweakIndex reads the index file, never for a GitHub source; nothing names the source", async () => {
  const src = { uri: "https://havoc.app/", dist: "./", components: [] };
  const file = packIndexFile([{ key: indexSource(src).key, refreshed: 5, pending: 0, error: null }],
    [{ source: indexSource(src).key, checked: 6, entry: JSON.stringify({ ...yt, version: "1" }) }]);
  let reads = 0;
  const f = { read: async () => { reads++; return file; } };
  const a = await askTweakIndex(src, { file: f });
  assert.equal(tweakSourceVerdict(a, ["com.google.ios.youtube"]), true);
  assert.equal(tweakSourceVerdict(a, ["x"]), false);
  assert.equal(await askTweakIndex({ uri: "https://other.example/", dist: "./" }, { file: f }), null, "not in the file");
  assert.equal(await askTweakIndex(githubDefaultsFrom([{ github: "a/b" }])[0], { file: f }), null);
  assert.equal(reads, 2);
  assert.equal(await askTweakIndex(src, { file: { read: async () => { throw new Error("no file"); } } }), null);
  assert.equal(await askTweakIndex(src, {}), null);
});

// F667: Show Incompatible also lists a Tweak Source's jailbreak-only tweaks: those its load leaves out (a theme, a
// tweak needing something only a jailbreak has) and those the Tweak Index says can't go into an app.
const stanza = (id, name, extra = {}) => Object.entries({
  Package: id, Name: name, Version: "1.0", Architecture: "iphoneos-arm64", Section: "Tweaks",
  Depends: "mobilesubstrate, firmware (>= 15.0)", Description: `${name} for YouTube`, Filename: `${id}.deb`, ...extra,
}).map(([k, v]) => `${k}: ${v}`).join("\n");
const PACKAGES = [
  stanza("app.ok", "Good Tweak"),
  stanza("jb.theme", "Jail Theme", { Section: "Themes" }),
  stanza("jb.activator", "Jail Gestures", { Depends: "libactivator" }),
  stanza("jb.system", "Jail Springboard", { Description: "Changes SpringBoard" }),
  stanza("mac.only", "Jail Mac", { Architecture: "darwin-arm64" }),
  // An older build of a tweak that fits never stands in for it.
  stanza("app.ok", "Good Tweak", { Version: "2.0", Depends: "libactivator" }),
].join("\n\n") + "\n";
const JB = ["jb.activator", "jb.system", "jb.theme"];

function liteCatalog() {
  const c = createCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" });
  c.setTweakVerdicts({ "jb.system@1.0": true, "app.ok@1.0": false });
  c.load("src", PACKAGES, "https://repo.example/", undefined, { tweaks: true });
  return c;
}
const ids = (rows) => rows.map((r) => r.id).sort();
const seen = (c) => ({
  list: c.list("src"), sections: c.sections("src"), all: c.sections(), app: c.list(ALL, APP_TWEAKS),
  search: c.search("jail"), good: c.search("good"), pkg: c.package("app.ok", "src"), usable: c.liteUsable("src"),
});

test("F667: with the switch off a Tweak Source lists only what can go into an app", () => {
  const c = liteCatalog();
  assert.deepEqual(ids(c.list("src")), ["app.ok"]);
  assert.deepEqual(ids(c.list(ALL, APP_TWEAKS)), ["app.ok"]);
  assert.deepEqual(c.search("jail"), []);
  assert.equal(c.package("jb.theme", "src"), null);
  assert.equal(c.package("jb.system", "src").stanza.injectable, true, "a hidden one still opens as before");
});

test("F667: with the switch on the jailbreak-only tweaks are listed, marked, never injectable", () => {
  const c = liteCatalog();
  c.setDevice({ ios: "17.0", jailbreak: "none" }, { filter: false });
  for (const rows of [c.list("src"), c.list(ALL, APP_TWEAKS)]) {
    assert.deepEqual(ids(rows), ["app.ok", ...JB], "no Mac build");
    for (const r of rows.filter((x) => x.id !== "app.ok")) {
      assert.equal(r.compat, "jailbreak");
      assert.equal(r.why, "Needs a jailbroken iPhone");
      assert.equal(r.jailbreakOnly, true);
    }
    const good = rows.find((r) => r.id === "app.ok");
    assert.equal(good.version, "1.0");
    assert.equal(good.jailbreakOnly, undefined);
  }
  assert.deepEqual(ids(c.search("jail")), JB);
  assert.equal(c.search("Jail Theme")[0].why, "Needs a jailbroken iPhone");
  for (const id of JB) {
    const { stanza: st } = c.package(id, "src");
    assert.ok(!st.injectable, id);
    assert.equal(st.jailbreakOnly, true, id);
  }
  assert.equal(c.package("jb.theme").stanza.jailbreakOnly, true, "opened from App Tweaks (All Sources)");
  assert.equal(c.package("app.ok", "src").stanza.injectable, true);
  assert.equal(c.liteUsable("src"), 1, "none of them counts as a tweak Lite can use");
});

test("F667: flipped live, off is exactly as before; a source's own switch wins", () => {
  const c = liteCatalog();
  const before = seen(c);
  const set = (filter) => c.setDevice({ ios: "17.0", jailbreak: "none" }, { filter });
  set(false);
  assert.equal(c.list("src").length, 4);
  set(true);
  assert.deepEqual(seen(c), before);
  // the source's own Works on My Phone off, All Sources' on
  c.setFilters({ src: { fit: false } }, { lite: true });
  assert.deepEqual(ids(c.list("src")), ["app.ok", ...JB]);
  // the source's own on, All Sources' off
  set(false);
  c.setFilters({ src: { fit: true } }, { lite: true });
  assert.deepEqual(ids(c.list("src")), ["app.ok"]);
  // loaded again (a refresh) with the switch on, then a verdict that says it can go into an app
  c.setFilters({}, { lite: true });
  c.load("src", PACKAGES, "https://repo.example/", undefined, { tweaks: true });
  assert.deepEqual(ids(c.list("src")), ["app.ok", ...JB]);
  c.setTweakVerdicts({ "jb.system@1.0": false });
  assert.equal(c.package("jb.system", "src").stanza.injectable, true);
  assert.equal(c.list("src").find((r) => r.id === "jb.system").jailbreakOnly, undefined);
});

test("shownTweakSources leaves the hidden keys out", () => {
  const list = [{ key: "a" }, { key: "b" }];
  assert.deepEqual(shownTweakSources(list, new Set(["b"])).map((s) => s.key), ["a"]);
  assert.equal(shownTweakSources(list, null), list);
});
