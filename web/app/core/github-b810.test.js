// B810: a GitHub app source lists every .ipa of a release as its own build of that version, not only the first.
// The assets below are these releases' own, as GitHub's releases API listed them on 2026-12-29.
import { test } from "node:test";
import assert from "node:assert/strict";
import { githubToAlt } from "./github.js";
import { parseSource } from "./altstore.js";
import { sameBuilds, buildLabels } from "./appbuilds.js";
import { tvHintUrls } from "./ipainfo.js";

const release = (repo, tag, files, extra = {}) => ({
  tag_name: tag, html_url: `https://github.com/${repo}/releases/tag/${tag}`, published_at: "2026-12-01T00:00:00Z", body: "",
  assets: files.map(([name, size]) => ({ name, size, browser_download_url: `https://github.com/${repo}/releases/download/${tag}/${name}` })),
  ...extra,
});
const YTKACE = release("itzzace/ytkace", "v1.3.2", [
  ["com.itzzace.ytkace_1.3.2_roothide.deb", 2686000], ["com.itzzace.ytkace_1.3.2_rootless.deb", 2685972],
  ["YTKACE_1.3.2_YouTube_21.51.1.ipa", 147025223], ["YTKACE_1.3.2_YouTube_iOS16_21.33.6.ipa", 135166270],
]);
const MANIC = release("Manic-EMU/ManicEMU", "v2.1.0", [
  ["ManicEMU.v2.1.0.SideloadJIT.ipa", 326348407], ["ManicEMU.v2.1.0.SideloadJIT.WithWatchOS.ipa", 332268919],
  ["ManicEMUTV.v2.1.0.SideloadJIT.ipa", 242935512],
]);
const PROVENANCE = release("Provenance-Emu/Provenance", "alpha", [
  ["core-manifest.md", 12240], ["Provenance-iOS-NoExtensions.ipa", 828001059], ["Provenance-iOS.ipa", 1239582034],
  ["Provenance-tvOS.ipa", 759150611],
], { prerelease: true });

const ipas = (rel) => rel.assets.filter((a) => a.name.endsWith(".ipa"));
const parsed = (rel) => parseSource("github", JSON.stringify([rel])).apps[0];
const names = (urls) => urls.map((u) => u.split("/").pop());

// F649a: the labels before the IPAs are read
for (const [label, rel, labels] of [["itzzace/ytkace v1.3.2", YTKACE, ["21.51.1", "iOS16 21.33.6"]],
  ["Manic-EMU/ManicEMU v2.1.0", MANIC, ["ManicEMU · Without Apple Watch App", "ManicEMU · With Apple Watch App", "ManicEMUTV · Without Apple Watch App"]],
  ["Provenance alpha", PROVENANCE, ["iOS · Without Extensions", "iOS · With Extensions", "tvOS · With Extensions"]]]) {
  test(`B810: ${label}: every IPA is a build of the one version, with its own URL and size`, () => {
    const want = ipas(rel).map((a) => [a.browser_download_url, a.size]);
    const { versions } = githubToAlt([rel]).apps[0];
    assert.deepEqual(versions.map((v) => [v.downloadURL, v.size]), want);
    assert.equal(new Set(versions.map((v) => v.version)).size, 1);

    const app = parsed(rel);
    assert.deepEqual(app.versions.map((v) => v.downloadURL), want.map(([u]) => u), "the source parser keeps them all");
    const builds = sameBuilds(app.versions, app.versions[0], () => null);
    assert.equal(builds.length, want.length, "Which Build? offers each");
    assert.deepEqual(buildLabels(builds, () => null), labels);
  });
}

test("B810: an Apple TV build named with a TV suffix is read; the IPA still decides", () => {
  assert.deepEqual(names(tvHintUrls(parsed(MANIC))), ["ManicEMUTV.v2.1.0.SideloadJIT.ipa"]);
  assert.deepEqual(names(tvHintUrls(parsed(PROVENANCE))), ["Provenance-tvOS.ipa"]);
  const files = (...f) => ({ name: "x", versions: f.map((n) => ({ version: "1", downloadURL: `https://cdn.example/${n}` })) });
  assert.deepEqual(names(tvHintUrls(files("ProvenanceTV.ipa", "App-TV.ipa", "ATVLoader2.ipa", "tv.ipa", "Activity.ipa"))),
    ["ProvenanceTV.ipa", "App-TV.ipa"]);
});

test("B810: builds only visionOS, a watch or a Mac runs are left out", () => {
  const rel = release("o/r", "v1", ["App.ipa", "App-visionOS.ipa", "App_xrOS_1.0.ipa", "App-watchOS.ipa", "App.macOS.ipa",
    "App-MacCatalyst.ipa", "App.WithWatchOS.ipa", "App+watchOS.ipa", "App-iOS-watchOS.ipa", "App-iOS-macOS.ipa",
    "App-tvOS.ipa", "macOS.Theme.ipa"].map((n) => [n, 1]));
  assert.deepEqual(names(githubToAlt([rel]).apps[0].versions.map((v) => v.downloadURL)),
    ["App.ipa", "App.WithWatchOS.ipa", "App+watchOS.ipa", "App-iOS-watchOS.ipa", "App-iOS-macOS.ipa", "App-tvOS.ipa", "macOS.Theme.ipa"]);
});
