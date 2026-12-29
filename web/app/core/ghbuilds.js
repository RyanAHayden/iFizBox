// F650: the IPAs an AltStore source leaves out of its own GitHub releases (a tvOS build, LiveContainer+SideStore).
// When an app's downloadURLs are github.com/<owner>/<repo>/releases/download/<tag>/<file>, the repo's releases are
// read once the lists are up and each other .ipa of a release the source already lists is added to the app, if the
// IPA's own bundle ID is the app's. A release the source doesn't list (a newer one) is never touched: the source says
// what is current. An added build is marked `fromGithub` (core/catalog.js addGhBuilds): it is never the one Install
// takes by itself, or an update. Pure apart from `backend.text` and `get`. Loaded when first needed (not at startup).
//
//   missingAssets(releases, app, listed) -> [{ anchor, url, size }]: `app` { urls } is one app's GitHub downloads,
//                                   `listed` a Set of the releaseKeys the source lists
//   readGhBuilds(apps, { backend, get, store, now, maxRepos, maxReads }) -> [{ key, id, url, anchor, size, platform,
//                                   minOSVersion, deviceFamily }]; `apps` [{ key, id, bundleId, urls }] (core/catalog.js
//                                   ghApps, `newest` the highest version the source lists); `get(url)` -> /api/ipainfo's JSON
//   siteBackend(base, fetchFn)   -> { text } through the site's proxy, for the apps (which ask GitHub directly)
// SPDX-License-Identifier: GPL-3.0-or-later
import { readGithubRepo, ipaAssets, githubDownload } from "./github.js";
import { KEY_PREFIXES } from "./storagekeys.js";
import { compareOS } from "./altparse.js"; // dotted versions by number: "3.8" is "3.8.0"

const PREFIX = KEY_PREFIXES.ghBuild;
const DAY = 86400000;
export const KEEP_MS = 30 * DAY;  // an IPA's answer (its bundle ID doesn't change); after it, read once more
export const RELEASES = 100;      // releases read per repo (the proxy's most): a source lists old ones too
export const MAX_REPOS = 80;     // repos asked about per load
export const MAX_READS = 60;      // IPAs not read before, per load; the rest wait for the next one
// worker/src/index.js PERMANENT: an IPA that won't read however often it's asked
const LASTING = new Set(["no_range", "not_zip", "no_plist", "bad_plist", "too_large", "not_found"]);

const repoKey = (g) => `${g.user}/${g.repo}`.toLowerCase();
export const releaseKey = (g, tag = g.tag, file = g.file) => `${repoKey(g)}\n${tag}\n${file}`;

export function missingAssets(releases, app, listed) {
  const out = [];
  const byTag = new Map(); // tag -> the app's first (newest) URL of that release, and its repo
  for (const url of app.urls) {
    const g = githubDownload(url);
    if (g && !byTag.has(g.tag)) byTag.set(g.tag, { url, g });
  }
  for (const release of releases) {
    const had = byTag.get(release?.tag_name);
    if (!had) continue;
    for (const a of ipaAssets(release)) {
      if (listed.has(releaseKey(had.g, release.tag_name, a.name))) continue;
      out.push({ anchor: had.url, url: a.browser_download_url, size: Number.isFinite(a.size) ? a.size : null });
    }
  }
  return out;
}

function kept(store, url, now) {
  try {
    const v = JSON.parse(store?.getItem(PREFIX + url) ?? "null");
    return v && typeof v.at === "number" && now - v.at < KEEP_MS ? v : null;
  } catch { return null; }
}

// What an IPA says about itself: { bundleId: null } when it can't be read for good, null when it wasn't answered.
async function ask(url, { get, store, now }) {
  let j;
  try { j = await get(url); } catch { return null; }
  const read = Boolean(j && typeof j === "object" && !j.code && !j.error);
  if (!read && !LASTING.has(j?.code)) return null;
  const v = read ? { at: now, bundleId: j.bundleId ?? null, platform: j.platform ?? null, version: j.version ?? null,
    minOSVersion: j.minOSVersion ?? null, deviceFamily: j.deviceFamily ?? null } : { at: now, bundleId: null };
  try { store?.setItem(PREFIX + url, JSON.stringify(v)); } catch { /* full or private: asked again next time */ }
  return v;
}

export async function readGhBuilds(apps, { backend, get, store = null, now = Date.now(), maxRepos = MAX_REPOS,
  maxReads = MAX_READS } = {}) {
  const repos = new Map();  // "<owner>/<repo>" -> { gh, apps: [app with that repo's URLs] }
  const listed = new Map(); // source key -> the releaseKeys it lists, any app's
  for (const app of apps ?? []) {
    let has = listed.get(app.key);
    if (!has) listed.set(app.key, has = new Set());
    const mine = new Map(); // repo -> this app's URLs in it
    for (const url of app.urls) {
      const g = githubDownload(url);
      if (!g) continue;
      has.add(releaseKey(g));
      const k = repoKey(g);
      if (!mine.has(k)) mine.set(k, { gh: { user: g.user, repo: g.repo }, urls: [] });
      mine.get(k).urls.push(url);
    }
    for (const [k, { gh, urls }] of mine) {
      if (!repos.has(k)) repos.set(k, { gh, apps: [] });
      repos.get(k).apps.push({ ...app, urls });
    }
  }
  const out = [];
  const taken = new Set(); // source key + URL: two entries of one bundle ID get it once
  let reads = 0;
  for (const { gh, apps: here } of [...repos.values()].slice(0, maxRepos)) {
    let releases;
    try {
      ({ releases } = await readGithubRepo(backend, gh, { now, perPage: RELEASES }));
    } catch (e) {
      if (e?.code === "rate_limited" || e?.status === 429) break; // asking on only makes it longer
      continue;
    }
    for (const app of here) {
      for (const m of missingAssets(releases, app, listed.get(app.key))) {
        const once = `${app.key}\n${m.url}`;
        if (taken.has(once)) continue;
        let info = kept(store, m.url, now);
        if (!info) {
          if (reads >= maxReads) continue;
          reads++;
          info = await ask(m.url, { get, store, now });
        }
        if (!info || info.bundleId !== app.bundleId) continue;
        // Only iOS's and tvOS's own: a Mac's or Vision Pro's IPA says neither (worker/src/ipainfo.js)
        if (info.platform !== "ios" && info.platform !== "tvos") continue;
        // a tag used again (nightly, alpha) can hold a file newer than anything the source lists
        if (app.newest && info.version && compareOS(info.version, app.newest) > 0) continue;
        taken.add(once);
        out.push({ key: app.key, id: app.id, ...m, platform: info.platform, minOSVersion: info.minOSVersion,
          deviceFamily: info.deviceFamily });
      }
    }
  }
  return out;
}

export function siteBackend(base, fetchFn = (u) => globalThis.fetch(u)) {
  return {
    async text(url) {
      const res = await fetchFn(`${base}/api/fetch?${new URLSearchParams({ url })}`);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return res.text();
    },
  };
}
