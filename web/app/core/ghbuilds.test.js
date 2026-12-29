// F650: the IPAs an AltStore source leaves out of its own GitHub releases. The releases, source entries and
// /api/ipainfo answers below are recorded ones (GitHub's releases API and ifizbox.com, 2026-12-29), cut to what is read.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readGhBuilds, siteBackend } from "./ghbuilds.js";
import { forgetGithubRepo, githubDownload } from "./github.js";
import { createCatalog, runCatalog } from "./catalog.js";
import { findUpgrades } from "./installed.js";
import { pickBuild, tvBuilds } from "./appbuilds.js";
import { installedOn } from "../screens/appletv.js";

beforeEach(() => forgetGithubRepo());

const dl = (repo, tag, file) => `https://github.com/${repo}/releases/download/${tag}/${file}`;
const release = (repo, tag, files, extra = {}) => ({
  tag_name: tag, html_url: `https://github.com/${repo}/releases/tag/${tag}`,
  assets: files.map(([name, size]) => ({ name, size, browser_download_url: dl(repo, tag, name) })), ...extra,
});

const PROV = "Provenance-Emu/Provenance";
const PROV_ID = "org.provenance-emu.provenance";
const PROV_RELEASES = [
  release(PROV, "alpha", [["Provenance-iOS-NoExtensions.ipa", 828001059], ["Provenance-iOS.ipa", 1239582034], ["Provenance-tvOS.ipa", 759150611]], { prerelease: true }),
  release(PROV, "3.3.1", [["Provenance.ipa", 1166502021]], { prerelease: true }),
  release(PROV, "3.3.0", [["Provenance-3.3.0-iOS.ipa", 1076407494], ["Provenance-3.3.0-tvOS.ipa", 781548550]]),
];
const PROV_SOURCE = { name: "Provenance", apps: [{
  name: "Provenance", bundleIdentifier: PROV_ID, developerName: "Provenance-EMU",
  versions: [{ version: "3.3.0", date: "2026-03-14", downloadURL: dl(PROV, "3.3.0", "Provenance-3.3.0-iOS.ipa"), size: 1076407494 }],
}] };
const info = (bundleId, platform, minOSVersion) => ({ bundleId, platform, minOSVersion, deviceFamily: platform === "tvos" ? [3] : [1, 2] });
const PROV_INFO = {
  [dl(PROV, "3.3.0", "Provenance-3.3.0-tvOS.ipa")]: info(PROV_ID, "tvos", "17.6"),
  [dl(PROV, "3.3.1", "Provenance.ipa")]: info(PROV_ID, "ios", "16.0"),
};

const QUARK = "QuarkSources/quarksources.github.io";
const QUARK_RELEASES = [release(QUARK, "v1.0", [["Cercube.ipa", 98201336], ["Filza-Escaped.ipa", 1000], ["Rewound.ipa", 2000]])];
const QUARK_SOURCE = { name: "Quantum Source", apps: [["Rewound", "com.louisanslow.record", "2019.7", "Rewound.ipa"],
  ["Filza Escaped", "com.dry05.filzaescaped11-12", "3.7", "Filza-Escaped.ipa"]].map(([name, bundleIdentifier, version, file]) =>
  ({ name, bundleIdentifier, versions: [{ version, downloadURL: dl(QUARK, "v1.0", file) }] })) };
const QUARK_INFO = { [dl(QUARK, "v1.0", "Cercube.ipa")]: info("com.google.ios.youtube", "ios", "11.0") };

const httpError = (status, code) => Object.assign(new Error(`HTTP ${status}`), { status, code });
function fake(releases, answers) {
  const asked = [], read = [];
  return {
    asked, read,
    backend: { async text(url) {
      asked.push(url);
      return JSON.stringify(url.includes("/releases") ? releases : { name: "repo" });
    } },
    get: async (url) => { read.push(url); return answers[url] ?? { code: "upstream" }; },
  };
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

function load(source, ios = "18.0") {
  const catalog = createCatalog();
  catalog.setDevice({ ios, jailbreak: "none" });
  catalog.loadAlt("alt:https://example.com/apps.json", JSON.stringify(source), ios);
  return catalog;
}
const KEY = "alt:https://example.com/apps.json";

test("githubDownload reads a release asset's URL, and nothing else", () => {
  assert.deepEqual(githubDownload(dl("a/b", "v1.0%2B2", "X%2BY.ipa")), { user: "a", repo: "b", tag: "v1.0+2", file: "X+Y.ipa" });
  assert.equal(githubDownload("https://github.com/a/b/raw/main/x.ipa"), null);
  assert.equal(githubDownload("https://example.com/a/b/releases/download/1/x.ipa"), null);
});

test("Provenance 3.3.0: its tvOS IPA shows in Apps for Apple TV, and the newer 3.3.1 is not added", async () => {
  const catalog = load(PROV_SOURCE);
  const { backend, get } = fake(PROV_RELEASES, PROV_INFO);
  assert.equal(catalog.collection("tvos").length, 0);

  const builds = await readGhBuilds(catalog.ghApps(), { backend, get });
  assert.deepEqual(builds.map((b) => b.url), [dl(PROV, "3.3.0", "Provenance-3.3.0-tvOS.ipa")]);
  assert.equal(runCatalog(catalog, "addGhBuilds", [builds]), 1);

  const [row] = catalog.collection("tvos");
  assert.deepEqual([row.id, row.tv, row.tvGithub, row.tvos], [PROV_ID, "3.3.0", true, undefined]);
  const { versions } = catalog.history(PROV_ID, KEY);
  assert.deepEqual(versions.map((v) => [v.version, v.platform, Boolean(v.fromGithub), v.candidate]),
    [["3.3.0", undefined, false, true], ["3.3.0", "tvos", true, false]]);
  assert.equal(tvBuilds(versions, () => null).newest.downloadURL, dl(PROV, "3.3.0", "Provenance-3.3.0-tvOS.ipa"));
});

test("an added build is not the default Install, an update, or a Changes entry", async () => {
  const catalog = load(PROV_SOURCE);
  const before = { pkg: catalog.package(PROV_ID, KEY), changes: catalog.versions() };
  const { backend, get } = fake(PROV_RELEASES, PROV_INFO);
  catalog.addGhBuilds(await readGhBuilds(catalog.ghApps(), { backend, get }));

  const pkg = catalog.package(PROV_ID, KEY);
  assert.equal(pkg.stanza.downloadURL, before.pkg.stanza.downloadURL);
  assert.equal(pkg.stanza.version, "3.3.0");
  assert.deepEqual(catalog.versions(), before.changes);
  assert.deepEqual(findUpgrades([{ id: PROV_ID, version: "3.3.0" }], () => pkg.row).available, []);
  // the Apple TV has an older one: a build the source left out is no update
  const rows = catalog.collection("tvos");
  assert.equal(installedOn([{ bundleID: PROV_ID, version: "3.2.1" }], {}, rows)[0].update, false);
  // and reading again changes nothing
  assert.equal(catalog.addGhBuilds(await readGhBuilds(catalog.ghApps(), { backend, get })), 0);
});

test("the builds stay when the source loads again", async () => {
  const catalog = load(PROV_SOURCE);
  const { backend, get } = fake(PROV_RELEASES, PROV_INFO);
  catalog.addGhBuilds(await readGhBuilds(catalog.ghApps(), { backend, get }));
  catalog.loadAlt(KEY, JSON.stringify(PROV_SOURCE), "18.0");
  assert.equal(catalog.history(PROV_ID, KEY).versions.length, 2);
  assert.equal(catalog.collection("tvos").length, 1);
});

test("a second iPhone build never asks Which Build?, and its row installs it", async () => {
  const LC = "LiveContainer/LiveContainer";
  const id = "com.kdt.livecontainer";
  const source = { name: "LC", apps: [{ name: "LiveContainer", bundleIdentifier: id,
    versions: [{ version: "3.8.0", downloadURL: dl(LC, "3.8.0", "LiveContainer.ipa") }] }] };
  const extra = dl(LC, "3.8.0", "LiveContainer%2BSideStore.ipa");
  const releases = [release(LC, "3.8.0", [["LiveContainer.ipa", 1]])];
  releases[0].assets.push({ name: "LiveContainer+SideStore.ipa", size: 2, browser_download_url: extra });
  const catalog = load(source);
  const { backend, get } = fake(releases, { [extra]: info(id, "ios", "15.0") });
  catalog.addGhBuilds(await readGhBuilds(catalog.ghApps(), { backend, get }));

  const { versions } = catalog.package(id, KEY).stanza.ipa;
  assert.deepEqual(versions.map((v) => v.downloadURL), [dl(LC, "3.8.0", "LiveContainer.ipa"), extra]);
  const never = () => assert.fail("asked Which Build?");
  assert.equal(await pickBuild(versions, versions[0], never, () => null), versions[0]);
  assert.equal(await pickBuild(versions, versions[1], never, () => null), versions[1]);
});

test("a source's newest build that needs a newer iOS: its GitHub sibling doesn't take its place", async () => {
  const source = structuredClone(PROV_SOURCE);
  source.apps[0].versions = [{ version: "3.3.0", minOSVersion: "26.0", downloadURL: dl(PROV, "3.3.0", "Provenance-3.3.0-iOS.ipa") },
    { version: "3.0.0", downloadURL: "https://example.com/old.ipa" }];
  const catalog = load(source);
  const extra = dl(PROV, "3.3.0", "Lite.ipa");
  const { backend, get } = fake([release(PROV, "3.3.0", [["Lite.ipa", 1]])], { [extra]: info(PROV_ID, "ios", "15.0") });
  catalog.addGhBuilds(await readGhBuilds(catalog.ghApps(), { backend, get }));
  assert.equal(catalog.package(PROV_ID, KEY).stanza.version, "3.0.0");
  const { versions } = catalog.history(PROV_ID, KEY);
  assert.deepEqual(versions.filter((v) => v.candidate).map((v) => v.version), ["3.0.0"]);
});

test("quarksources: other apps' IPAs in the same release are not added", async () => {
  const catalog = load(QUARK_SOURCE);
  const { backend, get, read } = fake(QUARK_RELEASES, QUARK_INFO);
  const builds = await readGhBuilds(catalog.ghApps(), { backend, get, store: memory() });
  assert.deepEqual(builds, []);
  assert.deepEqual([...new Set(read)], [dl(QUARK, "v1.0", "Cercube.ipa")], "what the source lists is never read again");
  assert.equal(catalog.addGhBuilds(builds), 0);
});

test("a Mac's or Vision Pro's IPA with a plain name, or a newer file under the same tag, is not added", async () => {
  const catalog = load(PROV_SOURCE);
  const other = dl(PROV, "3.3.0", "Provenance-Other.ipa"), newer = dl(PROV, "3.3.0", "Provenance-Next.ipa");
  const { backend, get, asked } = fake([release(PROV, "3.3.0", [["Provenance-Other.ipa", 1], ["Provenance-Next.ipa", 2]])], {
    [other]: info(PROV_ID, null, "1.0"), // worker/src/ipainfo.js: neither iphoneos nor appletvos
    [newer]: { ...info(PROV_ID, "ios", "15.0"), version: "3.3.1" },
  });
  assert.deepEqual(await readGhBuilds(catalog.ghApps(), { backend, get }), []);
  assert.ok(asked.some((u) => u.endsWith("/releases?per_page=100")), "old releases the source lists are read too");
});

test("a 429 changes nothing, and no more repos are asked about", async () => {
  const catalog = load({ name: "Both", apps: [...PROV_SOURCE.apps, ...QUARK_SOURCE.apps] });
  const before = catalog.history(PROV_ID, KEY);
  const asked = [];
  const backend = siteBackend("https://site.example", async (url) => { asked.push(url); return { ok: false, status: 429 }; });
  const builds = await readGhBuilds(catalog.ghApps(), { backend, get: async () => assert.fail("read an IPA") });
  assert.deepEqual(builds, []);
  assert.equal(catalog.addGhBuilds(builds), 0);
  assert.deepEqual(catalog.history(PROV_ID, KEY), before);
  assert.equal(asked.length, 2, "one repo: its page and its releases");
  assert.ok(asked.every((u) => u.startsWith("https://site.example/api/fetch?url=https%3A%2F%2Fapi.github.com%2Frepos%2F")));
});

test("an IPA's answer is kept: read once, a failed read asked again, at most maxReads a load", async () => {
  const catalog = load(PROV_SOURCE);
  const tv = dl(PROV, "3.3.0", "Provenance-3.3.0-tvOS.ipa");
  const store = memory();
  const failed = fake(PROV_RELEASES, {});
  assert.deepEqual(await readGhBuilds(catalog.ghApps(), { backend: failed.backend, get: failed.get, store }), []);
  const ok = fake(PROV_RELEASES, PROV_INFO);
  assert.equal((await readGhBuilds(catalog.ghApps(), { backend: ok.backend, get: ok.get, store })).length, 1);
  assert.equal((await readGhBuilds(catalog.ghApps(), { backend: ok.backend, get: ok.get, store })).length, 1);
  assert.deepEqual(ok.read, [tv]);
  const none = fake(PROV_RELEASES, PROV_INFO);
  assert.deepEqual(await readGhBuilds(catalog.ghApps(), { backend: none.backend, get: none.get, maxReads: 0 }), []);
});

test("a GitHub app source is not asked about: it lists every IPA already", () => {
  const catalog = createCatalog();
  catalog.loadAlt(KEY, JSON.stringify(PROV_RELEASES), "18.0", "github");
  assert.deepEqual(catalog.ghApps(), []);
});
