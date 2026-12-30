// F649a: Which Build? says in plain words what differs between the builds, offers only what this iOS runs, and reads
// each IPA's own minimum iOS first. The names, sizes and iOS values are the real ones, read on 2026-12-29: GitHub's
// releases (itzzace/ytkace, Manic-EMU/ManicEMU, Provenance-Emu/Provenance alpha), fastsign.dev's repo.json and, for
// YTKACE, the IPAs' own Info.plist through /api/ipainfo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLabels, offeredBuilds, pickBuild, versionBuildLabels } from "./appbuilds.js";
import { readBuilds } from "../screens/which-build.js";

const gh = (repo, tag, name, more = {}) => ({ version: "1", buildVersion: null,
  downloadURL: `https://github.com/${repo}/releases/download/${tag}/${name}`, ...more });
const nothing = () => null;
const ipa = (minOSVersion, platform = "ios") => ({ minOSVersion, platform, deviceFamily: [1, 2], from: "ipa" });

const YT = [gh("itzzace/ytkace", "v1.3.2", "YTKACE_1.3.2_YouTube_21.51.1.ipa"),
  gh("itzzace/ytkace", "v1.3.2", "YTKACE_1.3.2_YouTube_iOS16_21.33.6.ipa")];
const YT_INFO = new Map([[YT[0].downloadURL, ipa("17.0")], [YT[1].downloadURL, ipa("16.0")]]);
const ytInfo = (u) => YT_INFO.get(u) ?? null;

const MANIC = ["ManicEMU.v2.1.0.SideloadJIT.ipa", "ManicEMU.v2.1.0.SideloadJIT.WithWatchOS.ipa", "ManicEMUTV.v2.1.0.SideloadJIT.ipa"]
  .map((n) => gh("Manic-EMU/ManicEMU", "v2.1.0", n));
const PROV = ["Provenance-iOS-NoExtensions.ipa", "Provenance-iOS.ipa", "Provenance-tvOS.ipa"]
  .map((n) => gh("Provenance-Emu/Provenance", "alpha", n));

const fast = (file, minOSVersion, size) => ({ version: "7.6.7", buildVersion: null, minOSVersion, size,
  downloadURL: `https://github.com/Neoncat-OG/TrollStore-IPAs/releases/download/InfusePro/${file}` });

test("YTKACE: the iOS each IPA needs, not file names", () => {
  assert.deepEqual(buildLabels(YT, ytInfo), ["iOS 17 or later", "iOS 16"]);
  // not read yet: what differs in the names, without the shared part and .ipa
  assert.deepEqual(buildLabels(YT, nothing), ["21.51.1", "iOS16 21.33.6"]);
  // an App Store or description guess is not the IPA's word
  assert.deepEqual(buildLabels(YT, () => ({ minOSVersion: "17.0", from: "text" })), ["21.51.1", "iOS16 21.33.6"]);
});

test("Manic EMU and Provenance: the app parts in words", () => {
  assert.deepEqual(buildLabels(MANIC.slice(0, 2), nothing), ["Without Apple Watch App", "With Apple Watch App"]);
  assert.deepEqual(buildLabels(PROV.slice(0, 2), nothing), ["Without Extensions", "With Extensions"]);
  const two = (a, b) => buildLabels([gh("o/r", "1", a), gh("o/r", "1", b)], nothing);
  assert.deepEqual(two("App-1.0.ipa", "App-1.0-no-watch.ipa"), ["With Apple Watch App", "Without Apple Watch App"]);
  assert.deepEqual(two("App.ipa", "App-Pro%20Mod.ipa"), ["Standard", "Pro Mod"]);
});

test("Infuse (fastsign.dev): the source's own minimum iOS, else the versions in the names", () => {
  assert.deepEqual(buildLabels([fast("InfusePro-7.6.7-1.1.4.ipa", "10.0", 42854299), fast("InfusePro-7.6.7.ipa", "14.0", 40197875)], nothing),
    ["iOS 10", "iOS 14 or later"]);
  assert.deepEqual(buildLabels([fast("InfusePro-7.7.5-1.1.6.ipa", "14.0", 43610271), fast("InfusePro-7.7.5-1.1.5.ipa", "14.0", 39026309)], nothing),
    ["InfusePro 1.1.6", "InfusePro 1.1.5"]); // F649b: a tweak's versions
});

test("nothing readable differs: the file names stay, and the labels stay unique", () => {
  const at = (path) => ({ version: "1", downloadURL: `https://s/${path}` });
  assert.deepEqual(buildLabels([at("9f86d081884c7d65.ipa"), at("60303ae22b998861.ipa")], nothing), ["9f86d081884c7d65.ipa", "60303ae22b998861.ipa"]);
  assert.deepEqual(buildLabels([at("one/a.ipa"), at("two/a.ipa")], nothing), ["a.ipa · one", "a.ipa · two"]);
  const labels = buildLabels([at("one/App.ipa"), at("two/App.ipa"), at("App-Mod.ipa")], nothing);
  assert.equal(new Set(labels).size, 3);
});

test("the build for this iOS comes first; one it can't run is not offered, and one left asks nothing", async () => {
  assert.deepEqual(offeredBuilds([YT[1], YT[0]], "17.4", ytInfo), [YT[0], YT[1]]);
  assert.deepEqual(offeredBuilds(YT, "16.7", ytInfo), [YT[1]]);
  assert.deepEqual(offeredBuilds(YT, "15.0", ytInfo), []);
  const never = () => assert.fail("no sheet");
  assert.equal(await pickBuild(YT, YT[0], never, ytInfo, { ios: "15.0" }), YT[0]); // none runs: the install's checks say why
  assert.equal(await pickBuild(YT, YT[0], never, ytInfo, { ios: "16.7" }), YT[1]);
});

test("pickBuild reads the IPAs not read yet, then asks by what they say; an Apple TV IPA is dropped", async () => {
  const asked = [], read = async (urls) => { asked.push(urls); return YT_INFO; };
  let buttons;
  const ask = async (o) => { buttons = o.buttons; return 1; };
  assert.equal(await pickBuild(YT, YT[0], ask, nothing, { ios: "27.0", read }), YT[1]);
  assert.deepEqual(buttons, ["iOS 17 or later", "iOS 16"]);
  assert.deepEqual(asked, [YT.map((b) => b.downloadURL)]);
  const tv = async () => new Map([[MANIC[2].downloadURL, ipa(null, "tvos")]]);
  await pickBuild(MANIC, MANIC[0], ask, nothing, { ios: "27.0", read: tv });
  assert.deepEqual(buttons, ["Without Apple Watch App", "With Apple Watch App"]);
});

test("the Version page's rows of one version get the same labels", () => {
  const old = gh("itzzace/ytkace", "v1.0", "YTKACE_1.0.ipa", { version: "0.9" });
  assert.deepEqual([...versionBuildLabels([...YT, old], ytInfo).values()], ["iOS 17 or later", "iOS 16"]);
});

test("readBuilds: answers in time are returned, a slow one is left behind, the spinner goes", async () => {
  const log = [];
  const get = (u) => (u.endsWith("slow.ipa") ? new Promise(() => {}) : Promise.resolve({ minOSVersion: "16.0", platform: "ios" }));
  const got = await readBuilds(["https://s/f649a-fast.ipa", "https://s/f649a-slow.ipa"],
    { get, store: null, wait: 30, show: 1, hud: () => { log.push("shown"); return () => log.push("hidden"); } });
  assert.deepEqual([...got.keys()], ["https://s/f649a-fast.ipa"]);
  assert.deepEqual(log, ["shown", "hidden"]);
});
