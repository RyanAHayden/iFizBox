// B514b: a version's builds. A source can list one version (same version and build number) more than once with another
// IPA each time (fastsign.dev: four IPAs of one Infuse version); Install asks which. A new build number is a newer
// build, not a choice, and a tvOS IPA is never offered. Pure JS, no DOM: the sheet is passed in.
//
//   sameBuilds(versions, v)        -> the entries of an app's versions[] that are builds of `v` (same version and
//                                     build number, an IPA to sign, one per download URL, in the source's order);
//                                     [] when `v` itself is none of them
//   buildLabels(builds)            -> a different label for each: the IPA's file name, then (where two are alike) its
//                                     size, folder, server, else a number
//   pickBuild(versions, v, ask)    -> the build to install: `v` itself, with no sheet, when there is no choice; else
//                                     the one picked, or null for Cancel. `ask`: nav/actionsheet.js showActionSheet
//   uniqueVersions(versions)       -> the first (newest) entry of each version number, for the lists that name a
//                                     version once (Downgrade, Change Installed Version)
//   tvBuilds(versions)             -> { newest, only }: the Apple TV build, and whether that is all the app has
// SPDX-License-Identifier: GPL-3.0-or-later
import { signableDownload } from "./altstore.js";
import { sizeText } from "./appqueue.js";
import { withKnownPlatforms, deviceInfo } from "./ipainfo.js";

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

export function buildLabels(builds) {
  const all = builds.map((b) => ({ ...parts(b.downloadURL), size: sizeText(b.size) || "" }));
  const labels = all.map((p) => p.file);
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

export async function pickBuild(versions, v, ask, infoOf = deviceInfo) {
  let builds = sameBuilds(versions, v, infoOf);
  // B517: a tvOS candidate with no iOS build of its version: the newest build that is offered
  if (!builds.length && withKnownPlatforms([v], infoOf)[0]?.platform === "tvos") {
    const first = withKnownPlatforms(versions, infoOf).find(offered);
    if (first) builds = sameBuilds(versions, versions.find((x) => x.downloadURL === first.downloadURL), infoOf);
  }
  if (builds.length < 2) return builds[0] ?? v;
  const i = await ask({ title: WHICH_BUILD_TITLE, buttons: buildLabels(builds) });
  return i >= 0 ? builds[i] ?? null : null;
}

export function uniqueVersions(versions) {
  const seen = new Set();
  return (Array.isArray(versions) ? versions : []).filter((x) => x?.version && !seen.has(x.version) && seen.add(x.version));
}
