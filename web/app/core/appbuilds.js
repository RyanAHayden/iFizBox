// B514b: a version's builds. A source can list one version (same version and build number) more than once with another
// IPA each time (fastsign.dev: four IPAs of one Infuse version); Install asks which. A new build number is a newer
// build, not a choice, and a tvOS IPA is never offered. Pure JS, no DOM: the sheet is passed in.
//
//   sameBuilds(versions, v)        -> the entries of an app's versions[] that are builds of `v` (same version and
//                                     build number, an IPA to sign, one per download URL, in the source's order);
//                                     [] when `v` itself is none of them
//   buildLabels(builds)            -> F649a: a different label for each, in plain words, from what differs: what the
//                                     file names say ("Without Extensions", "With Apple Watch App"), else the minimum
//                                     iOS ("iOS 17 or later", "iOS 16"), else the rest of the name ("Standard" for one
//                                     with nothing of its own). Nothing readable: the file names. Alike ones get the
//                                     size, folder, server, else a number. F649b: names alike but for a tweak's version
//                                     number: "YTKACE 1.3.2", and offeredBuilds keeps only the newest, so nothing asks
//   versionBuildLabels(versions)   -> Map download URL -> label, for the versions that have several builds
//   offeredBuilds(builds, ios)     -> the ones this iOS runs, the best fit first ([] when none does)
//   pickBuild(versions, v, ask)    -> the build to install: `v` itself, with no sheet, when there is no choice; else
//                                     the one picked, or null for Cancel. `ask`: nav/actionsheet.js showActionSheet
//   uniqueVersions(versions)       -> the first (newest) entry of each version number, for the lists that name a
//                                     version once (Downgrade, Change Installed Version)
//   tvBuilds(versions)             -> { newest, only }: the Apple TV build, and whether that is all the app has
// SPDX-License-Identifier: GPL-3.0-or-later
import { signableDownload } from "./altstore.js";
import { sizeText } from "./appqueue.js";
import { withKnownPlatforms, deviceInfo, withIpaInfo } from "./ipainfo.js";
import { runsOn, compareOS } from "./altparse.js";

export const WHICH_BUILD_TITLE = "Which Build?";

const offered = (x) => x?.platform !== "tvos" && signableDownload(x?.downloadURL).ok;

export { withKnownPlatforms };

// F612d: what an app has for Apple TV: `newest`, its first listed tvOS build that can be downloaded (or null), and
// `only`, true when every build is tvOS's (nothing for the iPhone). `versions`: every entry (history()'s for an app
// with iPhone builds too: its stanza has only those).
export function tvBuilds(versions, infoOf = deviceInfo) {
  const list = withKnownPlatforms(versions, infoOf);
  return {
    // F650: the source's own tvOS build before one it left out of its releases
    newest: list.find((x) => x.platform === "tvos" && !x.fromGithub && signableDownload(x.downloadURL).ok)
      ?? list.find((x) => x.platform === "tvos" && signableDownload(x.downloadURL).ok) ?? null,
    only: list.length > 0 && list.every((x) => x.platform === "tvos"),
  };
}

export function sameBuilds(versions, v, infoOf = deviceInfo) {
  const list = withKnownPlatforms(versions, infoOf);
  v = list[(Array.isArray(versions) ? versions : []).indexOf(v)] ?? withKnownPlatforms([v], infoOf)[0];
  // a tvOS entry listed first stands for the version's first iOS build
  const base = v && (offered(v) ? v : v.platform === "tvos" ? list.find((x) => offered(x) && x.version === v.version) : null);
  if (!base) return [];
  // F650: a build the source left out is never asked about beside the source's: picked by itself, it is the one
  if (base.fromGithub) return [base];
  const seen = new Set();
  return list.filter((x) => {
    if (x.fromGithub || !offered(x) || x.version !== base.version || (x.buildVersion || null) !== (base.buildVersion || null)) return false;
    if (seen.has(x.downloadURL)) return false;
    seen.add(x.downloadURL);
    return true;
  });
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function parts(url) {
  try {
    const u = new URL(url);
    const path = u.pathname.split("/").filter(Boolean).map(decode);
    return { file: path.at(-1) || u.hostname, folder: path.at(-2) || "", host: u.hostname };
  } catch { return { file: String(url), folder: "", host: "" }; }
}

// ---- F649a: what differs between the builds, in plain words ------------------------------------------------------

// What a file name says about an app part: [the words when it has it, when it hasn't, the name's way of saying each]
const FEATURES = [
  ["With Extensions", "Without Extensions",
    /(^|[^a-z])with[-_ .]?(?:app[-_ .]?)?extensions?(?![a-z])/i,
    /(^|[^a-z])(?:no|without)[-_ .]?(?:app[-_ .]?)?(?:extensions?|plugins?)(?![a-z])/i],
  ["With Apple Watch App", "Without Apple Watch App",
    /(^|[^a-z])with[-_ .]?(?:apple[-_ .]?)?watch(?:[-_ .]?(?:os|app))?(?![a-z])/i,
    /(^|[^a-z])(?:no|without)[-_ .]?(?:apple[-_ .]?)?watch(?:[-_ .]?(?:os|app))?(?![a-z])/i],
];
const VERSION_WORD = /^(v?\d+(\.\d+)*|ios\d+(\.\d+)*)$/i;
const NOISE = /^(\d{6,}|(?=.*\d)(?=.*[a-f])[0-9a-f]{7,})$/i; // an id or a hash says nothing to a person

// What an IPA's own Info.plist says is its minimum iOS (never an App Store or description guess).
const ownInfo = (info) => (info && info.from !== "ipa" ? { ...info, minOSVersion: null } : info);
const judged = (b, infoOf) => withIpaInfo(b, ownInfo(infoOf(b.downloadURL)));
const short = (os) => String(os).replace(/(\.0)+$/, "");

// F649b: file names alike but for one dotted number (YTKACE_1.3.2_…, YTKACE_1.3.1_…) are newer and older versions of
// a tweak, not a choice. null when anything else differs; else each build's { number, label: "YTKACE 1.3.2" }.
function tweakVersions(builds) {
  const names = builds.map((b) => parts(b.downloadURL).file.replace(/\.ipa$/i, "")
    .replace(/(\D)\.|\.(?!\d)/g, "$1 ").split(/[-_\s+()[\]]+/).filter(Boolean));
  const [first] = names;
  if (builds.length < 2 || names.some((n) => n.length !== first.length)) return null;
  const differ = first.map((_, i) => i).filter((i) => names.some((n) => n[i].toLowerCase() !== first[i].toLowerCase()));
  if (differ.length !== 1) return null;
  const [at] = differ;
  const numbers = names.map((n) => n[at].replace(/^v/i, ""));
  // "iOS_16.0" is the iOS a build needs: a real choice
  if (/^(tv)?ios$/i.test(first[at - 1] ?? "") || !numbers.every((n) => /^\d+(\.\d+)+$/.test(n))) return null;
  if (new Set(numbers).size !== numbers.length) return null;
  const name = first.slice(0, at).reverse().find((w) => !VERSION_WORD.test(w) && !NOISE.test(w));
  return numbers.map((number) => ({ number, label: name ? `${name} ${number}` : number }));
}

// The builds' names without what they all share: a label each from what is left, "" for one that has nothing of its own.
function plainLabels(builds, files, infoOf) {
  const names = files.map((file) => {
    let stem = file.replace(/\.ipa$/i, "");
    const has = FEATURES.map(([, , on, off]) => {
      const hit = off.test(stem) ? false : on.test(stem) ? true : null;
      if (hit !== null) stem = stem.replace(hit ? on : off, "$1 ");
      return hit;
    });
    // a dot stays only inside a number ("21.51.1"); no lookbehind: iOS 15
    return { has, words: stem.replace(/(\D)\.|\.(?!\d)/g, "$1 ").split(/[-_\s+()[\]]+/).filter(Boolean) };
  });
  // a part named on some builds only: the others are the opposite
  const features = names.map(({ has }) => FEATURES.flatMap(([yes, no], f) => {
    if (has[f] !== null) return [has[f] ? yes : no];
    const said = new Set(names.map((n) => n.has[f]).filter((x) => x !== null));
    return said.size === 1 ? [said.has(true) ? no : yes] : [];
  }));
  const counts = names.map(({ words }) => words.reduce((m, w) => m.set(w.toLowerCase(), (m.get(w.toLowerCase()) ?? 0) + 1), new Map()));
  const rest = names.map(({ words }) => {
    const shared = new Map(words.map((w) => [w.toLowerCase(), Math.min(...counts.map((c) => c.get(w.toLowerCase()) ?? 0))]));
    return words.filter((w) => {
      const k = w.toLowerCase(), n = shared.get(k);
      if (n > 0) { shared.set(k, n - 1); return false; }
      return !NOISE.test(w);
    });
  });
  const join = (lists) => lists.map((l, i) => [...l, ...features[i]].join(" · "));
  const own = (list) => list.map((words) => words.join(" "));
  const words = own(rest.map((l) => l.filter((w) => !VERSION_WORD.test(w))));
  const plain = words.map((w, i) => [w, ...features[i]].filter(Boolean).join(" · "));
  if (new Set(plain).size === plain.length) return plain;
  // the words don't tell them all apart: the iOS each needs does, when every build says one
  const mins = builds.map((b) => judged(b, infoOf).minOSVersion || null);
  const distinct = [...new Set(mins.map((m) => m && short(m)))];
  if (mins.every(Boolean) && distinct.length > 1) {
    const top = distinct.reduce((a, b) => (compareOS(a, b) < 0 ? b : a));
    return plain.map((p, i) => [`iOS ${short(mins[i])}${short(mins[i]) === top ? " or later" : ""}`, p].filter(Boolean).join(" · "));
  }
  return join(own(rest).map((w) => (w ? [w] : [])));
}

export function buildLabels(builds, infoOf = deviceInfo) {
  const tweaks = tweakVersions(builds);
  if (tweaks) return tweaks.map((t) => t.label);
  const all = builds.map((b) => ({ ...parts(b.downloadURL), size: sizeText(b.size) || "" }));
  const plain = plainLabels(builds, all.map((p) => p.file), infoOf);
  // nothing readable differs: the file names stay
  const labels = plain.some(Boolean) ? plain.map((l) => l || "Standard") : all.map((p) => p.file);
  const alike = (i) => labels.some((l, j) => j !== i && l === labels[i]);
  for (const key of ["size", "folder", "host"]) {
    const same = labels.map((_, i) => alike(i));
    // only a detail that tells some of the alike ones apart is worth its room
    const helps = labels.map((l, i) => same[i] && labels.some((m, j) => m === l && all[j][key] !== all[i][key]));
    labels.forEach((l, i) => { if (helps[i] && all[i][key]) labels[i] = `${l} · ${all[i][key]}`; });
  }
  const twice = labels.map((_, i) => alike(i));
  const count = new Map();
  return labels.map((l, i) => {
    if (!twice[i]) return l;
    count.set(l, (count.get(l) ?? 0) + 1);
    return `${l} (${count.get(l)})`;
  });
}

// F649a: this device's iOS, and how to read IPAs' Info.plists (read(urls) -> Promise<Map url -> info>), handed in by
// screens/which-build.js; without them every build is offered and only what is already kept is used.
const env = { ios: () => null, read: async () => new Map() };
export const setBuildEnv = (more) => { Object.assign(env, more); };

// F649a: the builds to offer on `ios`, the ones that fit this iPhone first (not iPad-only, then the newest iOS they are
// made for). None when none runs: nothing is asked, and the install's own checks say why.
export function offeredBuilds(builds, ios = env.ios(), infoOf = deviceInfo) {
  const seen = builds.map((b) => ({ b, j: judged(b, infoOf) }));
  const running = seen.filter(({ j }) => runsOn(j, ios));
  const pad = ({ j }) => Number(Array.isArray(j.deviceFamily) && j.deviceFamily.length > 0 && !j.deviceFamily.map(Number).includes(1));
  const fit = running
    .sort((x, y) => pad(x) - pad(y) || compareOS(y.j.minOSVersion || "0", x.j.minOSVersion || "0"))
    .map(({ b }) => b);
  // F649b: of a tweak's versions, only the newest this iOS runs
  const tweaks = tweakVersions(fit);
  if (!tweaks) return fit;
  return [fit[tweaks.reduce((best, t, i) => (compareOS(t.number, tweaks[best].number) > 0 ? i : best), 0)]];
}

// F649a: the labels of every build of a version that has several, by download URL (the Version page's rows).
export function versionBuildLabels(versions, infoOf = deviceInfo) {
  const out = new Map();
  for (const v of Array.isArray(versions) ? versions : []) {
    if (out.has(v.downloadURL)) continue;
    const builds = sameBuilds(versions, v, infoOf);
    if (builds.length < 2) continue;
    buildLabels(builds, infoOf).forEach((l, i) => out.set(builds[i].downloadURL, l));
  }
  return out;
}

export async function pickBuild(versions, v, ask, infoOf = deviceInfo, { ios = env.ios(), read = env.read } = {}) {
  let info = infoOf;
  const listed = () => {
    let builds = sameBuilds(versions, v, info);
    // B517: a tvOS candidate with no iOS build of its version: the newest build that is offered
    if (!builds.length && withKnownPlatforms([v], info)[0]?.platform === "tvos") {
      const first = withKnownPlatforms(versions, info).find(offered);
      if (first) builds = sameBuilds(versions, versions.find((x) => x.downloadURL === first.downloadURL), info);
    }
    return builds;
  };
  let builds = listed();
  // F649a: a choice is judged by what each IPA says (its minimum iOS, its platform): ask the ones not read yet
  if (builds.length > 1) {
    const got = await read(builds.map((b) => b.downloadURL).filter((u) => !infoOf(u)));
    if (got?.size) { info = (u) => got.get(u) ?? infoOf(u); builds = listed(); }
  }
  if (builds.length > 1) builds = offeredBuilds(builds, ios, info);
  if (builds.length < 2) return builds[0] ?? v;
  const i = await ask({ title: WHICH_BUILD_TITLE, buttons: buildLabels(builds, info) });
  return i >= 0 ? builds[i] ?? null : null;
}

export function uniqueVersions(versions) {
  const seen = new Set();
  return (Array.isArray(versions) ? versions : []).filter((x) => x?.version && !seen.has(x.version) && seen.add(x.version));
}
