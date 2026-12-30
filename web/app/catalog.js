// The screens' handle on the package catalog. The catalog itself (core/catalog.js) lives in the parse worker;
// this file feeds it every source's Packages index and forwards the screens' questions to it.
//
//   await catalog.ensure();                    // every source loaded for getArch(), at most once per refresh
//   catalog.sections(key)  catalog.list(key, section)  catalog.search(q)  catalog.author(name)
//   catalog.package(id, key)  catalog.has(names)       // all promises; key "*" = All Sources
//   catalog.changes()  catalog.onChange(f)             // the Changes tab (core/changes.js)
//   catalog.setHiddenAuthors(names)                    // Hide by Author (F104): sent like the hidden sections
//   catalog.setBlocked(ids)                            // Block (F226): blocked packages, sent likewise
//   catalog.setHidden(names)                           // Section Visibility: sent to the worker before the next question
//   catalog.setDevice(device, { filter })              // Works on my phone (F17, device.js): likewise
//   catalog.setFilters(stored, { lite })               // Source Filters (F382, device.js): likewise
//   catalog.installed()  catalog.upgrades(holds)       // dpkg's status file (F7): rows or null; { available, ignored }
//   catalog.setIgnoredVersions(map, { onSettle })      // Ignore This Version (F281): { id: version }, kept in the page
//   catalog.altSource(key)                     // an AltStore source's page data (F9, core/altstore.js), or null
//   catalog.setStatus(text)  catalog.reloadInstalled() // the site's upload (kept on the device); the app re-reads dpkg
//
// Cydia's model: the package lists change when the sources are refreshed, not on every visit. A source's
// Packages text is kept in IndexedDB (core/cache.js) and reused while it is newer than the source's last
// change (`contentAt`, set by the Sources tab's Refresh or Add when what the source serves changed, F660; `updated`
// on an older record); after a change it is fetched again. Package
// lists go through filterArch (core/apt.js matchesArch, in the worker) with backend.js getArch().
import { getBackend, getParser, getArch } from "./backend.js";
import { repoLayout } from "./core/apt.js";
import { openIndexCache } from "./core/cache.js";
import { ALL, freshLists, createCatalog } from "./core/catalog.js";
import { openSeenStore, recordRefresh, dayGroups, ownPicks } from "./core/changes.js";
import { withEntries } from "./core/altstore.js";
import { looksLikeStatus, apps } from "./core/installed.js";
import { isAltKey, takeRefreshedText } from "./core/altstore.js";
import { allSaved, readTvHints, ipaInfoUrl } from "./core/ipainfo.js";
import { PUBLIC_SITE } from "./core/handoff.js";
import { hiddenAltApps } from "./core/appoffer.js";
import { detectMode } from "./core/settings.js";
import { splitIgnoredVersions } from "./core/appupdates.js";
import { isGithubSource, githubSourceText } from "./core/github.js"; // F304
import { nativeBridge } from "./native.js";
import { displayName } from "./core/sources.js"; // F456
import { log as appLog, sourceLine } from "./core/applog.js"; // F601

export { ALL };

const loaded = new Map(); // source key -> { sig, count, error }
let running = null;       // the ensure() in flight
let cache;                // Promise of the IndexedDB cache, or of null where there is none

function indexCache() {
  return (cache ??= openIndexCache().catch(() => null));
}

// F660: when what the source serves last changed (core/sources.js refreshSource).
const changedAt = (source) => source.contentAt ?? source.updated ?? 0;
const signature = (source, arch) => `${arch}|${source.uri}|${source.dist}|${(source.components ?? []).join(" ")}|${changedAt(source)}`;

// One source's Packages text: every component's index joined (a dist repo has one per component).
async function packagesText(source, arch) {
  const layout = repoLayout(source, arch);
  const db = await indexCache();
  const parts = [];
  let firstError = null;
  let partial = false; // F660: an index that is there didn't come: asked again after the next refresh
  for (const file of layout.packages) {
    const dir = file.slice(0, -"Packages".length);
    const cacheKey = `packages:${dir}`;
    try {
      const hit = db && (await db.get(cacheKey));
      if (hit && hit.savedAt >= changedAt(source)) {
        parts.push(hit.value);
        continue;
      }
    } catch {
      // a broken cache only costs a fetch
    }
    try {
      const { text } = await getBackend().packages(dir);
      parts.push(text);
      db?.put(cacheKey, text).catch(() => {});
    } catch (e) {
      firstError ??= e;
      partial ||= e?.code !== "not_found";
    }
  }
  if (!parts.length && firstError) throw firstError;
  return { text: parts.join("\n\n"), root: layout.root, partial };
}

// F302: a Tweak Source (the sideload build): rootless and rootful tweaks both go into an app, so a dist repo's index
// is read for iphoneos-arm64 and iphoneos-arm (BigBoss has only the latter); a flat repo has one index for both.
const tweakArches = (source) => (String(source.dist || "./").endsWith("/") ? ["iphoneos-arm64"] : ["iphoneos-arm64", "iphoneos-arm"]);
async function tweakPackagesText(source) {
  const parts = [];
  let root = null, firstError = null, partial = false;
  for (const a of tweakArches(source)) {
    try {
      const r = await packagesText(source, a);
      root = r.root;
      partial ||= r.partial;
      if (r.text) parts.push(r.text);
    } catch (e) {
      firstError ??= e;
      partial ||= e?.code !== "not_found";
    }
  }
  if (!parts.length && firstError) throw firstError;
  return { text: parts.join("\n\n"), root, partial };
}

// ---- Changes (core/changes.js): every reload that loaded something files what it saw, under one `now`. ----
let seenStore;            // Promise of the first-seen store, or of null where there is no IndexedDB
const changeListeners = new Set();

function seen() {
  return (seenStore ??= openSeenStore().catch(() => null));
}

// F661: only the sources the worker got packages for since the last filing are asked about, and the first-seen store
// is read once for the whole pass (`passSeen`, core/changes.js recordRefresh).
const unfiled = new Set(); // source keys
let passSeen = null; // the running pass's records read from the store
let filings = Promise.resolve(); // one at a time: each sees what the last one saved

// `now`: the pass's own time, so a load filed in several goes still counts as one refresh. -> how many were new.
function recordSeen(now) {
  return (filings = filings.then(async () => {
    const keys = [...unfiled];
    unfiled.clear();
    if (!keys.length) return 0;
    try {
      const store = await seen();
      if (!store) return 0;
      const triples = await getParser().catalog("versions", [keys]);
      return await recordRefresh(store, triples, now, passSeen ?? {});
    } catch {
      for (const k of keys) unfiled.add(k);
      return 0; // Changes is a nicety: a failed write only means the next refresh files these instead
    }
  }));
}

// F9: an AltStore source's JSON, cached like a Packages text (reused while newer than the source's last change).
async function altText(source) {
  const fresh = takeRefreshedText(source.uri); // B694: the refresh just read it
  if (fresh != null) return fresh;
  const db = await indexCache();
  const cacheKey = `altstore:${source.uri}`;
  try {
    const hit = db && (await db.get(cacheKey));
    if (hit && hit.savedAt >= changedAt(source)) return hit.value;
  } catch {
    // a broken cache only costs a fetch
  }
  const text = await getBackend().text(source.uri, { keep: true });
  return text; // kept by loadSource once it parsed, so a broken answer never replaces the last good copy
}

// B567: the copy stored from a source's last load, however old: { text, root, fresh } (`fresh`: still newer than
// its last change) or null.
async function storedCopy(source, arch, { tweaks }) {
  const db = await indexCache();
  if (!db) return null;
  const since = changedAt(source);
  try {
    if (isAltKey(source.key)) {
      const hit = await db.get(`altstore:${source.uri}`);
      return hit ? { text: hit.value, root: null, fresh: hit.savedAt >= since } : null;
    }
    if (isGithubSource(source)) {
      const hit = await db.get(`github:${source.uri}`);
      return hit ? { ...hit.value, fresh: false } : null;
    }
    const parts = [];
    let root = null, fresh = true;
    for (const a of tweaks ? tweakArches(source) : [arch]) {
      const layout = repoLayout(source, a);
      for (const file of layout.packages) {
        const hit = await db.get(`packages:${file.slice(0, -"Packages".length)}`);
        if (hit) { parts.push(hit.value); root = layout.root; }
        fresh &&= Boolean(hit) && hit.savedAt >= since;
      }
    }
    return parts.length ? { text: parts.join("\n\n"), root, fresh } : null;
  } catch {
    return null; // a broken cache only costs a fetch
  }
}

// What the worker has packages for (a load that worked), whatever happened since.
const held = new Set();

// The candidate is the newest version this phone's iOS runs (core/altstore.js), so the iOS is in the signature.
// F16a: the record's `format` (Scarlet, ESign, GBox…) picks the reader in the worker.
// F178: the jailbreak app never lists the lite iFizBox IPA (core/appoffer.js hiddenAltApps).
async function parseSource(source, arch, { text, root }, { tweaks }) {
  const count = isAltKey(source.key)
    ? await getParser().catalog("loadAlt", [source.key, undefined, device?.device.ios ?? null, source.format ?? null, hiddenAltApps(detectMode())], text)
    : await getParser().catalog("load", [source.key, undefined, root, arch, ...(tweaks ? [{ tweaks: true }] : [])], text);
  held.add(source.key);
  unfiled.add(source.key);
  return count;
}

// `current()`: false once a later look at the source list asked for this source again (its answer wins).
// `landed()`: the worker has new packages.
async function loadSource(source, arch, sig, { tweaks = false, current = () => true, landed = () => {} } = {}) {
  // F16a: a source only its own app can read (an encrypted GBox one) has no apps to load: its page says why.
  if (isAltKey(source.key) && source.unsupported) {
    await getParser().catalog("remove", [source.key]);
    held.delete(source.key);
    loaded.set(source.key, { sig, count: 0, error: source.unsupported });
    return;
  }
  // The last refresh found nothing for this arch (Telesphoreo's Release lists no arm64): nothing to fetch.
  const empty = !isAltKey(source.key) && !tweaks && source.count === 0 && !source.error;
  // B567: the stored copy first, so a fetch that hangs or fails leaves the source listed as it last was.
  if (!empty && !held.has(source.key)) {
    const copy = await storedCopy(source, arch, { tweaks });
    if (copy && !copy.fresh && current()) {
      try {
        const count = await parseSource(source, arch, copy, { tweaks });
        if (!current()) return;
        loaded.set(source.key, { sig: null, count, error: null });
        landed();
      } catch {
        // a copy that no longer parses: the fetch below replaces it
      }
    }
  }
  // B567: a source whose last refresh failed keeps what it has: asking it again would only wait on it again.
  if (source.error && held.has(source.key)) {
    loaded.set(source.key, { sig, count: loaded.get(source.key)?.count ?? 0, error: null });
    return;
  }
  const t0 = Date.now(), at = (t1, e) => appLog(sourceLine({ url: source.uri || source.url || source.key, ms: t1 - t0, ...e })); // F601
  try {
    let got;
    if (isAltKey(source.key)) got = { text: await altText(source), root: null };
    // F304: a GitHub repo's releases (core/github.js) stand in for a Packages index.
    else got = empty ? { text: "", root: null } : isGithubSource(source) ? await githubSourceText(getBackend(), source)
      : tweaks ? await tweakPackagesText(source) : await packagesText(source, arch);
    if (!current()) return;
    const t1 = Date.now();
    const count = await parseSource(source, arch, got, { tweaks });
    at(t1, { bytes: got.text?.length, parseMs: Date.now() - t1, count });
    if (!current()) return;
    loaded.set(source.key, { sig, count, error: null, partial: got.partial });
    const db = await indexCache();
    if (isAltKey(source.key)) keepAlt(db, source, got.text);
    else if (!empty && isGithubSource(source)) db?.put(`github:${source.uri}`, { text: got.text, root: got.root }).catch(() => {});
    landed();
  } catch (e) {
    at(Date.now(), { error: e });
    if (!current()) return;
    // Keep what the worker had (if anything) and say why on the source's Sections page.
    loaded.set(source.key, { sig, count: loaded.get(source.key)?.count ?? 0, error: e?.message || String(e) });
  }
}

// An AltStore JSON that parsed is stored, unless it came from the store already (then its age stays).
async function keepAlt(db, source, text) {
  try {
    const key = `altstore:${source.uri}`;
    const hit = await db?.get(key);
    if (hit?.value !== text || hit.savedAt < changedAt(source)) await db?.put(key, text);
  } catch {
    // a broken cache only costs a fetch
  }
}

// F456: this load's failures among `sources` (`results`: key -> { error }): a repo whose packages didn't load or
// parse. Left out: one whose refresh failed (its record has `error`, which the refresh reports), one never refreshed
// yet (its first refresh reports it) and one only its own app can read.
export function loadFailures(sources, results) {
  const out = [];
  for (const s of sources ?? []) {
    const reason = results.get(s.key)?.error;
    if (reason && s.updated && !s.error && !s.unsupported) out.push({ title: displayName(s), detail: String(reason) });
  }
  return out;
}

// B567: sources that landed while others are still out are filed and told (onPartial) after this long, together.
const PARTIAL_MS = 100;
const partialListeners = new Set();
const wanted = new Map(); // source key -> the signature last asked for
// F660: source key -> the `updated` it was last asked at. An unchanged source isn't loaded again, but one whose load
// failed (or came short of an index) is tried again after each refresh.
const triedAt = new Map();
const asLoaded = (s, sig) => {
  const had = loaded.get(s.key);
  return had?.sig === sig && (!(had.error || had.partial) || triedAt.get(s.key) === s.updated);
};
let rescan = null; // the pass in flight, told to look at the source list again
let sourceLoad = null; // B839: the pass in flight's wait for one source's load: (key) -> promise
// A load waits this long for a source, then ends without it; an answer that comes later still counts.
let loadTimeout = 60_000;

// -> `load`, or after loadTimeout the source marked as not answering.
function giveUpOn(load, key, sig, current) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (current()) {
        loaded.set(key, { sig, count: loaded.get(key)?.count ?? 0, error: "Not Responding" });
        appLog(sourceLine({ url: key, ms: loadTimeout, error: "no answer yet: Not Responding, the load goes on without it" })); // F601
        load.then(async () => {
          if (current() && await recordSeen(Date.now())) for (const f of changeListeners) f();
        }).catch(() => {});
      }
      resolve();
    }, loadTimeout);
    timer?.unref?.();
  });
  return Promise.race([load, late]).finally(() => clearTimeout(timer));
}

async function run() {
  const now = Date.now();
  const pending = new Map(); // source key -> its load
  let sources = [];
  let reloaded = false;
  let tweakSources = false;
  let added = 0;
  let timer = null;
  let told = false;
  passSeen = {};
  const file = () => recordSeen(now).then((n) => { added += n; });
  const tell = () => { for (const f of [...partialListeners]) { try { f(); } catch { /* one listener's error stops no other */ } } };
  const landed = () => {
    timer ??= setTimeout(() => {
      timer = null;
      file().then(() => { if (pending.size) { told = true; tell(); } });
    }, PARTIAL_MS);
  };
  const scan = async () => {
    const arch = getArch();
    sources = await getBackend().sources();
    const keys = new Set(sources.map((s) => s.key));
    for (const key of new Set([...loaded.keys(), ...pending.keys()])) {
      if (!keys.has(key)) {
        loaded.delete(key);
        held.delete(key);
        wanted.delete(key);
        triedAt.delete(key);
        pending.delete(key);
        await getParser().catalog("remove", [key]);
      }
    }
    // F37: a phone without a jailbreak sees AltStore sources only; APT ones aren't fetched until the type changes.
    const appsOnly = device?.device.jailbreak === "none";
    // F302: except in the sideload app, where APT sources are Tweak Sources: their injectable tweaks only.
    tweakSources = appsOnly && detectMode() === "sideload";
    for (const s of sources) {
      const tweaks = tweakSources && !isAltKey(s.key);
      if (appsOnly && !isAltKey(s.key) && !tweaks) continue;
      const sig = signature(s, arch) + (isAltKey(s.key) ? `|${device?.device.ios ?? ""}` : "") + (tweaks ? "|tweaks" : "");
      if (asLoaded(s, sig) || (pending.has(s.key) && wanted.get(s.key) === sig)) continue;
      reloaded = true;
      wanted.set(s.key, sig);
      triedAt.set(s.key, s.updated);
      const current = () => wanted.get(s.key) === sig;
      const job = giveUpOn(loadSource(s, arch, sig, { tweaks, current, landed }), s.key, sig, current).then(() => {
        if (!current()) return;
        const bad = loadFailures([s], loaded); // F456: said once: a source isn't loaded again until it changes
        if (bad.length) for (const f of [...failListeners]) { try { f(bad); } catch { /* the load itself stands */ } }
      }).finally(() => { if (pending.get(s.key) === job) pending.delete(s.key); });
      pending.set(s.key, job);
    }
  };
  // A call to ensure() while this pass runs looks again, so a source that changed meanwhile doesn't wait behind one
  // that hangs; a load it replaces is no longer waited for.
  let wake = null;
  const first = scan();
  let scanning = first;
  const rescanned = new Set(); // B839: waits on one source, to look again (its load may have been replaced)
  rescan = () => { scanning = scanning.then(scan).catch(() => {}); wake?.(); for (const f of rescanned) f(); rescanned.clear(); };
  sourceLoad = async (key) => {
    for (;;) {
      const again = new Promise((resolve) => rescanned.add(resolve));
      const seenScan = scanning;
      await seenScan;
      if (seenScan !== scanning) continue;
      if (!pending.has(key)) return;
      await Promise.race([again, pending.get(key)]);
    }
  };
  await first;
  for (;;) {
    const woke = new Promise((resolve) => { wake = resolve; });
    let seenScan;
    do { seenScan = scanning; await seenScan; } while (seenScan !== scanning);
    if (!pending.size) break;
    await Promise.race([woke, ...pending.values()]);
  }
  rescan = null;
  clearTimeout(timer);
  if (tweakSources) await watchTweakIndex(reloaded ? sources.filter((s) => !isAltKey(s.key)) : []); // B377
  if (reloaded) await file();
  if (added) for (const f of changeListeners) f();
  if (told) tell();
  if (reloaded) fireLoaded();
  if (reloaded && detectMode() === "sideload") setTimeout(() => findTvBuilds().catch(() => {}), TV_READ_AFTER_MS)?.unref?.(); // F628
  if (reloaded) setTimeout(() => findGhBuilds().catch(() => {}), TV_READ_AFTER_MS)?.unref?.(); // F650
  if (reloaded) appLog(`catalog loaded ${sources.length} sources in ${Date.now() - now} ms`); // F601
  return sources;
}

// B98: told each time an ensure() put new or refreshed sources' packages in the worker, whoever asked for it (the
// reload bar, a source page opened right after Add Source, Search), so an open Search runs its query again.
const loadListeners = new Set();
const failListeners = new Set(); // F456: told the repos that didn't load or parse, [{ title, detail }]
function fireLoaded() {
  for (const f of [...loadListeners]) { try { f(); } catch { /* one listener's error stops no other */ } }
}

// Loads whatever changed since the last call (new, removed or refreshed sources, or a new arch). Calls made
// while one runs share it.
function ensure() {
  if (!running) running = run().finally(() => { running = null; rescan = null; passSeen = null; });
  else if (rescan) rescan();
  else return running.then(ensure); // the pass is closing: what changed since gets the next one
  return running;
}

let first = null; // the first ensure, so search keystrokes don't each re-read the source list
const ready = () => (first ??= ensure());
// B839: ensure() for one source: settles once `key`'s load is in the worker, however long the others take.
async function ensureSource(key) {
  while (running && !rescan) await running.catch(() => {}); // the pass is closing: the next one looks
  first = ensure();
  first.catch(() => {}); // ensure()'s own callers report it; this one hears of a failed source list through sourceLoad
  await sourceLoad(key);
}
// Section Visibility (F24): the hidden section names, sent to the worker ahead of the next question, so the
// worker's catalog filters every list, Search and Changes with them (core/catalog.js setHidden).
let hidden = [];
let hiddenSent = true;
function setHidden(names) {
  const next = [...new Set(names ?? [])].sort();
  if (JSON.stringify(next) === JSON.stringify(hidden)) return;
  hidden = next;
  hiddenSent = false;
  for (const f of changeListeners) f(); // the Changes tab redraws without the hidden sections
}

// Hide by Author (F104): the hidden author names, sent like the hidden sections (core/catalog.js setHiddenAuthors).
let hiddenAuthors = [];
let hiddenAuthorsSent = true;
function setHiddenAuthors(names) {
  const next = [...new Set(names ?? [])].sort();
  if (JSON.stringify(next) === JSON.stringify(hiddenAuthors)) return;
  hiddenAuthors = next;
  hiddenAuthorsSent = false;
  for (const f of changeListeners) f();
}

// Block (F226): the blocked package ids (core/settings.js blocked), sent like the hidden sections
// (core/catalog.js setBlocked).
let blocked = [];
let blockedSent = true;
function setBlocked(ids) {
  const next = [...new Set(ids ?? [])].sort();
  if (JSON.stringify(next) === JSON.stringify(blocked)) return;
  blocked = next;
  blockedSent = false;
  for (const f of changeListeners) f();
}

// F281: Ignore This Version ({ id: version }, core/settings.js ignoredVersions). Kept here, in the page, not sent to
// the worker: upgrades() below moves the rows at those versions under ignored (core/appupdates.js), and
// app-updates.js does the same for the remembered apps. `onSettle(next)` is told when entries went (a newer version
// came, or the installed one reached it), so the setting can drop them.
let ignoredVersionMap = {};
let ignoredVersionSettle = null;
function setIgnoredVersions(map, { onSettle } = {}) {
  const next = map && typeof map === "object" && !Array.isArray(map) ? { ...map } : {};
  if (onSettle !== undefined) ignoredVersionSettle = typeof onSettle === "function" ? onSettle : null;
  if (JSON.stringify(next) === JSON.stringify(ignoredVersionMap)) return;
  ignoredVersionMap = next;
  for (const f of changeListeners) f();
}
function settleIgnoredVersionMap(next) {
  if (JSON.stringify(next) === JSON.stringify(ignoredVersionMap)) return;
  ignoredVersionMap = { ...next };
  try { ignoredVersionSettle?.(next); } catch { /* the setting stays; settled again next time */ }
}

// Works on my phone (F17): the device every row is judged for, and whether what can't work is left out. Sent like
// the hidden sections, ahead of the next question (core/catalog.js setDevice).
let device = null;
let deviceSent = true;
function setDevice(next, { filter = true } = {}) {
  const v = next ? { device: { ios: next.ios ?? null, jailbreak: next.jailbreak }, filter: Boolean(filter) } : null;
  if (JSON.stringify(v) === JSON.stringify(device)) return;
  // F37: leaving Not Jailbroken: the APT sources skipped so far load before the next question.
  if (device?.device.jailbreak === "none" && v?.device.jailbreak !== "none") first = null;
  device = v;
  deviceSent = false;
  if (v) deviceKnown?.(); // F382
  for (const f of changeListeners) f();
}

// F382: no question is answered before the device is known (device.js initDevice sends it once the app said which
// iOS it runs), so a list shows its loading state instead of rows judged for the wrong phone. Never waits for ever:
// after DEVICE_WAIT_MS the questions go ahead with what there is.
const DEVICE_WAIT_MS = 4000;
let deviceKnown;
const deviceReady = new Promise((resolve) => { deviceKnown = resolve; setTimeout(resolve, DEVICE_WAIT_MS)?.unref?.(); });

// F382: Source Filters (core/sourcefilters.js): the stored choices and the build, sent like the hidden sections
// (core/catalog.js setFilters). Null until device.js sends them: the worker then filters nothing.
let filters = null;
let filtersSent = true;
function setFilters(stored, { lite = false } = {}) {
  const next = { stored: stored ?? {}, lite: Boolean(lite) };
  if (JSON.stringify(next) === JSON.stringify(filters)) return;
  filters = next;
  filtersSent = false;
  for (const f of changeListeners) f();
}

// F160: what IPAs said about themselves (core/ipainfo.js), kept on this device: all of it with the first question,
// then each new one as an app page reads it, so its rows show the green check or red X from then on.
let ipaLoaded = false;
let ipaPending = {};
function setIpaInfo(map) {
  ipaPending = { ...ipaPending, ...map };
  for (const f of changeListeners) f();
}

// F628: the sideload build reads the IPAs that may be unlabeled tvOS builds, once the lists are up. What says tvOS
// is sent on as it comes (several answers together), and the lists on screen draw again (onLoaded, onGenres,
// onTvFound).
const TV_READ_AFTER_MS = 1000;
const tvListeners = new Set();
let tvFound = {}, tvSoon = null;
async function findTvBuilds() {
  const urls = await getParser().catalog("tvHints", []);
  if (!urls?.length) return;
  const base = getBackend().kind === "http" ? "" : PUBLIC_SITE;
  let store = null;
  try { store = globalThis.localStorage ?? null; } catch { /* storage blocked */ }
  await readTvHints(urls, {
    store,
    get: (u) => globalThis.fetch(ipaInfoUrl(u, base)).then((r) => r.json()),
    found: (url, info) => {
      if (info.platform !== "tvos") return;
      tvFound[url] = info;
      tvSoon ??= setTimeout(() => {
        const map = tvFound;
        tvFound = {};
        tvSoon = null;
        setIpaInfo(map);
        fireLoaded(); // Search and package pages
        for (const f of [...genreListeners, ...tvListeners]) { try { f(); } catch { /* one listener's error stops no other */ } }
      }, 500);
    },
  });
}

// F650: the IPAs a source leaves out of its GitHub releases, asked about once the lists are up (core/ghbuilds.js).
// The apps ask GitHub and the IPAs through the site, like the website does, so GitHub's limit per phone isn't used up.
let ghRun = null, ghAgain = false;
function findGhBuilds() {
  if (ghRun) { ghAgain = true; return ghRun; } // lists that landed meanwhile get one more look
  return ghRun = (async () => {
    const apps = await getParser().catalog("ghApps", []);
    if (!apps?.length) return;
    const { readGhBuilds, siteBackend } = await import("./core/ghbuilds.js");
    const backend = getBackend(), base = backend.kind === "http" ? "" : PUBLIC_SITE;
    let store = null;
    try { store = globalThis.localStorage ?? null; } catch { /* storage blocked */ }
    const builds = await readGhBuilds(apps, {
      backend: base ? siteBackend(base) : backend,
      get: (u) => globalThis.fetch(ipaInfoUrl(u, base)).then((r) => r.json()),
      store,
    });
    if (!builds.length || !(await getParser().catalog("addGhBuilds", [builds]))) return;
    fireLoaded(); // Search, package pages and Version History
    for (const f of [...genreListeners, ...tvListeners, ...changeListeners]) { try { f(); } catch { /* one listener's error stops no other */ } }
  })().finally(() => {
    ghRun = null;
    if (ghAgain) { ghAgain = false; findGhBuilds().catch(() => {}); }
  });
}

// B377: the sideload build's Tweak Sources: what the Tweak Index (and this device's checks) found can't go into an app
// (screens/tweaks.js catalogVerdicts / onTweakVerdicts) is sent to the worker with the next question, so App Tweaks,
// Search and Sections leave it out (core/catalog.js setTweakVerdicts). B391: both, and what the user has (tweaksKnown: their
// apps, the tweaks in them, what this phone found to work), are there before the first list is drawn.
let verdictsPending = {};
let verdictsHooked = null;
function setTweakVerdicts(map) {
  if (!map || !Object.keys(map).length) return;
  verdictsPending = { ...verdictsPending, ...map };
  for (const f of changeListeners) f();
}
async function watchTweakIndex(tweakSources) {
  let mod;
  try {
    mod = await (verdictsHooked ??= import("./screens/tweaks.js").then((m) => {
      m.onTweakVerdicts(setTweakVerdicts);
      setTweakVerdicts(m.catalogVerdicts());
      return m;
    }));
  } catch { verdictsHooked = null; return; }
  // Both come from this phone (the index is a shipped file), so this is quick; the limit only keeps a stuck store or
  // shell from holding the lists for ever (a late answer still counts for the next list).
  const asked = [mod.tweaksKnown().then(setTweakKnown)];
  if (tweakSources.length) asked.push(mod.loadTweakIndex(tweakSources));
  await Promise.race([Promise.allSettled(asked), new Promise((r) => setTimeout(r, INDEX_WAIT_MS)?.unref?.())]);
}
const INDEX_WAIT_MS = 5000;
let tweakKnown = null, tweakKnownSent = true;
function setTweakKnown(next) {
  if (JSON.stringify(next) === JSON.stringify(tweakKnown)) return;
  tweakKnown = next;
  tweakKnownSent = false; // Changes (All Sources' apps) lists no Tweak Source's tweak: nothing to tell it
}

// ---- Installed (F7): dpkg's status file, parsed in the worker beside the catalog. In the app the native
// backend reads it (N3: `ifizboxNative.dpkgStatus()` resolves to the text of /var/lib/dpkg/status, or
// /var/jb/var/lib/dpkg/status rootless; core/installed.js STATUS_PATHS); on the site the visitor uploads it and
// it is kept in IndexedDB on the device, never sent anywhere. ----
const STATUS_KEY = "dpkg:status";
let statusSent = null; // Promise of the worker's installed count (-1: no status file), once sent

export const statusSource = () => (typeof nativeBridge()?.dpkgStatus === "function" ? "native" : "upload");

async function statusText() {
  if (statusSource() === "native") return (await nativeBridge().dpkgStatus()) ?? null;
  const db = await indexCache();
  return (db && (await db.get(STATUS_KEY))?.value) ?? null;
}

function sendStatus() {
  return (statusSent ??= statusText().catch(() => null)
    .then((text) => getParser().catalog("setInstalled", [], text ?? undefined)));
}

// The site's upload: checked, kept on the device, then handed to the worker. Resolves to the installed count.
async function setStatus(text) {
  if (!looksLikeStatus(text)) throw new Error("That isn't a dpkg status file. Choose the file named status from /var/jb/var/lib/dpkg/ (rootless) or /var/lib/dpkg/.");
  const db = await indexCache();
  await db?.put(STATUS_KEY, text);
  statusSent = getParser().catalog("setInstalled", [], text);
  const n = await statusSent;
  for (const f of changeListeners) f();
  return n;
}

// The app: read dpkg's status again (after an install or remove).
async function reloadInstalled() {
  statusSent = null;
  await sendStatus();
  for (const f of changeListeners) f();
}

// `wait` false (B567, catalog.partial): from what the worker has now, with sources still loading.
const askWith = (wait) => async (op, args) => {
  await deviceReady; // F382
  const load = running ?? ready();
  if (wait) await load;
  else load.catch(() => {}); // B568: starts the first load, waits for none
  await sendStatus();
  if (!hiddenSent) {
    hiddenSent = true;
    await getParser().catalog("setHidden", [hidden]);
  }
  if (!hiddenAuthorsSent) {
    hiddenAuthorsSent = true;
    await getParser().catalog("setHiddenAuthors", [hiddenAuthors]);
  }
  if (!blockedSent) {
    blockedSent = true;
    await getParser().catalog("setBlocked", [blocked]);
  }
  if (!deviceSent) {
    deviceSent = true;
    await getParser().catalog("setDevice", device ? [device.device, { filter: device.filter }] : [null]);
  }
  if (!filtersSent) {
    filtersSent = true;
    await getParser().catalog("setFilters", filters ? [filters.stored, { lite: filters.lite }] : [null]);
  }
  if (!ipaLoaded) {
    ipaLoaded = true;
    let store = null;
    try { store = globalThis.localStorage ?? null; } catch { /* storage blocked */ }
    ipaPending = { ...allSaved(store), ...ipaPending };
  }
  if (Object.keys(ipaPending).length) {
    const m = ipaPending;
    ipaPending = {};
    await getParser().catalog("setIpaInfo", [m]);
  }
  if (Object.keys(verdictsPending).length) {
    const m = verdictsPending;
    verdictsPending = {};
    await getParser().catalog("setTweakVerdicts", [m]);
  }
  if (!tweakKnownSent) {
    tweakKnownSent = true;
    await getParser().catalog("setTweakKnown", [tweakKnown]);
  }
  const got = await getParser().catalog(op, args);
  // installedOnly: dpkg's own entry of an installed package with the same ID, not the source's app
  const empty = got == null || got.length === 0 || got.total === 0 || Boolean(got.installedOnly);
  return empty ? (await askUnadded(op, args)) ?? got : got;
};
const ask = askWith(true);

// A Find Sources source not added yet, read from its URL into a catalog of its own, so its page and its apps' pages
// open as an added source's do while Search, Browse and Changes never see its apps. Only a question naming its key
// reads it, that is, opening it.
const unadded = new Map(); // key -> Promise<{ url, c }>
async function unaddedCatalog(key) {
  if ((await getBackend().sources()).some((s) => s.key === key)) return null;
  // import(), not static: this file loads at startup (module-graph.test.js).
  const [{ loadDirectory }, { recommendedSeed }] = await Promise.all([import("./core/directory.js"), import("./core/sourcelist.js")]);
  const found = (await loadDirectory()).find((s) => recommendedSeed({ url: s.url }).key === key);
  if (!found) return null;
  if (!unadded.has(key)) {
    const p = getBackend().text(found.url).then((text) => {
      const c = createCatalog();
      c.loadAlt(key, text, device?.device.ios ?? null);
      return { url: found.url, c };
    });
    unadded.set(key, p);
    p.catch(() => unadded.delete(key)); // a failed read is tried again
  }
  const got = await unadded.get(key);
  got.c.setHiddenAuthors(hiddenAuthors);
  got.c.setBlocked(blocked);
  got.c.setDevice(device?.device ?? null, { filter: device?.filter });
  if (filters) got.c.setFilters(filters.stored, { lite: filters.lite });
  return got;
}
const UNADDED_OPS = new Set(["package", "history", "list", "sections", "altSource"]);
async function askUnadded(op, args) {
  const key = UNADDED_OPS.has(op) ? args.find(isAltKey) : null;
  const src = key ? await unaddedCatalog(key) : null;
  const got = src?.c[op](...args);
  if (op !== "package" || !got) return got;
  // Install on this page asks first; the source is added once the app is installed (shared-app-preview.js).
  return { ...got, preview: { url: src.url, found: true } }; // found: in Find Sources
}

// The Changes tab's questions (catalog.changes, installed, upgrades, appPackage), asked through `q`.
function listReads(q) {
  const appPackage = (id, name, key) => q("appPackage", [id, name, key]);
  return {
    appPackage,
    // The last 7 days, [{ day, rows: [{ ...row, change: "new" | "updated", seen }] }], newest day first
    // (core/changes.js dayGroups). B482: plus each remembered app's own source's row where All Sources shows
    // another source's copy (`own`).
    changes: async (now = Date.now()) => {
      const rows = await q("list", [ALL, ALL]);
      const store = await seen();
      if (!store) return [];
      const recs = await withEntries(await apps().then((s) => s.all()).catch(() => []), appPackage); // B562
      const own = (await Promise.all(ownPicks(rows, recs).map(([key, id]) => q("row", [id, key]).catch(() => null)))).filter(Boolean);
      return dayGroups(await store.all(), rows, { now, own });
    },
    // The installed packages as rows (each with `installed`, its version), or null before a status file came.
    installed: () => q("installed", []),
    // { available: [row], ignored: [row] }: installed packages with a newer version on a source (core/installed.js);
    // `holds` (Ignored Upgrades) go under ignored, and so do the status file's dpkg holds, except in the app, where
    // `holds` is dpkg's own list already (core/settings.js holds.sync) and newer than the file.
    // F281: rows at a version set with Ignore This Version go under ignored too (`ignoredVersion: true`).
    upgrades: async (holds = []) => splitIgnoredVersions(await q("upgrades", [holds, { dpkgHolds: statusSource() !== "native" }]),
      ignoredVersionMap),
  };
}

// F450: the Rating sort. The worker filters (no sort); the stars come from the review server (every rated package in
// one answer, kept here 5 minutes) and core/ratingsort.js ranks by them, unrated last.
// A server that doesn't answer in RATINGS_WAIT leaves the list unrated this time (the answer is still kept for the next).
const RATINGS_FOR = 5 * 60 * 1000, RATINGS_WAIT = 3000;
let ratingsKept = null; // { at, ratings: Promise }
function reviewRatings(now = Date.now()) {
  if (!ratingsKept || now - ratingsKept.at > RATINGS_FOR) {
    const api = getBackend().reviews;
    ratingsKept = { at: now, ratings: api?.ratings ? api.ratings().catch(() => ({})) : Promise.resolve({}) };
  }
  return Promise.race([ratingsKept.ratings, new Promise((done) => setTimeout(done, RATINGS_WAIT, {}))]);
}
// F452: install counts for Popular, kept like the ratings (5 minutes; no answer in RATINGS_WAIT = no counts this time).
let installsKept = null; // { at, counts: Promise }
function installCounts(now = Date.now()) {
  if (!installsKept || now - installsKept.at > RATINGS_FOR) {
    const api = getBackend().installs;
    installsKept = { at: now, counts: api?.counts ? api.counts().catch(() => ({})) : Promise.resolve({}) };
  }
  return Promise.race([installsKept.counts, new Promise((done) => setTimeout(done, RATINGS_WAIT, {}))]);
}
// Both, for the Popular, Rating and Installs sorts (core/ratingsort.js rankByScore).
export const scores = async () => {
  const [ratings, installs] = await Promise.all([reviewRatings(), installCounts()]);
  return { ratings, installs };
};
async function refineByScore(rows, opts, q) {
  const [out, got, mod] = await Promise.all([q("refine", [rows, { ...opts, sort: "popular" }]), scores(), import("./core/ratingsort.js")]);
  return mod.rankByScore(out, opts.sort, got);
}
// F450a: a package with no rating here falls back to its depiction's (Sileo) stars. Per list at most DEPICTION_CAP
// depictions are fetched, DEPICTION_PARALLEL at a time, each once per session (a miss is kept too); what isn't
// back within DEPICTION_WAIT ranks unrated this time and is there next time.
const DEPICTION_CAP = 100, DEPICTION_PARALLEL = 4, DEPICTION_WAIT = 4000;
const depictionKept = new Map(); // id -> [average, count] | null
const depictionBusy = new Set();
async function depictionRatings(rows, ours, sort, q) {
  const { ratingOf } = sort;
  const ids = [...new Set(rows.map((r) => r.id))].filter((id) => !ratingOf(ours, id) && !depictionKept.has(id) && !depictionBusy.has(id)).slice(0, DEPICTION_CAP);
  if (ids.length) {
    const queue = (await q("depictionUrls", [ids])).filter(([id]) => !depictionKept.has(id));
    for (const id of ids) if (!queue.some(([queued]) => queued === id)) depictionKept.set(id, null);
    queue.forEach(([id]) => depictionBusy.add(id));
    const work = async () => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        const [id, url] = one;
        try { depictionKept.set(id, sort.depictionStars(JSON.parse(await getBackend().text(url)))); } catch { depictionKept.set(id, null); }
        depictionBusy.delete(id);
      }
    };
    const all = Promise.all(Array.from({ length: DEPICTION_PARALLEL }, work));
    await Promise.race([all, new Promise((done) => setTimeout(done, DEPICTION_WAIT))]);
  }
  const found = {};
  for (const r of rows) if (depictionKept.get(r.id)) found[r.id] = depictionKept.get(r.id);
  return sort.withDepiction(ours, found);
}
async function refineByRating(rows, { sort, ...filters }, q) {
  // loaded only now: one module fewer at startup (app.js's import cap)
  const [out, ours, mod] = await Promise.all([q("refine", [rows, filters]), reviewRatings(), import("./core/ratingsort.js")]);
  return mod.rankByRating(out, await depictionRatings(out, ours, mod, q).catch(() => ours));
}
// F455: the App Store's stars for the IPA apps (Popular's third tier): the Worker on the site, Apple itself in the app.
let storeLoader = null;
function storeLoaderOf() {
  return storeLoader ??= import("./core/applookup.js").then((m) => {
    const backend = getBackend(), direct = backend.kind !== "http";
    const get = direct ? (url) => backend.text(url) : (url) => globalThis.fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));
    return m.storeRatingsLoader({ get, direct, country: m.regionOf(globalThis.navigator?.language), store: globalThis.localStorage ?? null });
  });
}
// F618: the batch lookup itself, for Hide Outdated Apps (screens/storeage.js): its load(ids, wait) and known(id).
export const storeLookup = () => storeLoaderOf();
// B763: Popular's order was given before all the App Store's ratings were in, and now they are: told once, however many
// popular() calls were waiting for them.
const rankingListeners = new Set();
let rankingSoon = null;
function rankingChanged() {
  rankingSoon ??= setTimeout(() => {
    rankingSoon = null;
    for (const f of [...rankingListeners]) { try { f(); } catch { /* one listener's error stops no other */ } }
  }, 0);
}
async function storeRatings(q) {
  const ids = await q("storeCandidates");
  if (!ids.length) return {};
  // B761: in the lists' paced line. Loaded only now: screens/storeage.js imports this file.
  return (await import("./screens/storeage.js")).storeAsk.bulkGet(ids, RATINGS_WAIT, rankingChanged);
}
// F514: the App Store's [average, count, name, version] for these bundle IDs (lower case keys), what has answered by
// `wait` ms; an app the App Store doesn't know is left out.
export async function storeInfo(bundleIds, wait = RATINGS_WAIT) {
  const ids = [...new Set((bundleIds ?? []).filter(Boolean))];
  return ids.length ? (await storeLoaderOf())(ids, wait) : {};
}
// B644: the App Store's category of every app with a bundle ID (core/appstore.js): asked in batches in the background,
// kept on disk, and Browse told (onGenres) as answers come in. A read gives what is kept now, never waits for Apple.
const genreListeners = new Set();
let genreCacheOf = null;
function genreCacheLoader() {
  return genreCacheOf ??= Promise.all([import("./core/appstore.js"), import("./core/applookup.js")]).then(([a, m]) => {
    const backend = getBackend(), direct = backend.kind !== "http";
    const get = direct ? (url) => backend.text(url) : (url) => globalThis.fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))));
    // B762: in the lists' paced line, loaded only now like storeRatings'
    const turn = async (send) => (await import("./screens/storeage.js")).storeAsk.turn(send);
    const cache = a.genreCache({ get, direct, turn, country: m.regionOf(globalThis.navigator?.language), store: globalThis.localStorage ?? null });
    let soon = null; // answers arrive in a burst: Browse is told at most twice a second
    cache.onChange(() => { soon ??= setTimeout(() => { soon = null; for (const f of [...genreListeners]) { try { f(); } catch { /* one listener's error stops no other */ } } }, 500); });
    return cache;
  });
}
// Starts the lookups for the apps whose source gives no category (what isn't kept yet), without waiting for them.
export async function fillGenres(ids) {
  if (!ids?.length) return;
  (await genreCacheLoader()).fill(ids).catch(() => {});
}
async function noSectionGenres(q) {
  try {
    const ids = await q("noSectionBundles");
    if (!ids?.length) return null;
    const cache = await genreCacheLoader();
    cache.fill(ids).catch(() => {});
    const out = cache.genres();
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}
async function popularByRating(opts, q) {
  const [ours, installs] = await Promise.all([reviewRatings(), installCounts()]);
  const mod = await import("./core/ratingsort.js");
  const wide = await q("popular", [{ ...opts, limit: 200, ratings: ours, installs }]);
  const [ratings, store] = await Promise.all([depictionRatings(wide, ours, mod, q).catch(() => ours), storeRatings(q).catch(() => ({}))]);
  return q("popular", [{ ...opts, ratings, installs, store }]);
}

// What a package page, Search and Browse ask, through `q` (B568).
function pageReads(q) {
  return {
    sections: (key = ALL, opts) => q("sections", opts ? [key, opts] : [key]),
    list: (key = ALL, section = ALL) => q("list", [key, section]),
    search: (text, filters) => q("search", filters ? [text, filters] : [text]), // F35: core/catalog.js search filters
    author: (name) => q("author", [name]),
    categories: async () => q("categories", [await noSectionGenres(q)]), // F46: Home's Browse (core/catalog.js)
    browse: async (category) => q("browse", [category, await noSectionGenres(q)]),
    popular: (opts) => popularByRating(opts, q), // F450: best rated first
    // F124, Browse's lists (core/catalog.js): Free Apps / Tweaks / Themes, Featured (refs [{ key, id }]), and New or
    // Recently Updated (`kind` "new" | "updated") from the Changes tab's records; with no IndexedDB, from the
    // sources' own version dates only.
    free: (kind) => q("free", [kind]),
    featured: (refs) => q("featured", [refs]),
    collection: (id) => q("collection", [id]), // F154: Browse's Collections (core/catalog.js COLLECTIONS)
    refine: (rows, opts) => (opts?.sort === "rating" ? refineByRating(rows, opts, q) // F450
      : ["popular", "installs"].includes(opts?.sort) ? refineByScore(rows, opts, q)
      : q("refine", opts ? [rows, opts] : [rows])), // F426b: a list's filters and sort (core/catalog.js refine)
    fresh: async (kind, now = Date.now()) => {
      const rows = await q("list", [ALL, ALL]);
      const store = await seen();
      const records = store ? await store.all()
        : (await q("versions", [])).filter((v) => Number.isFinite(v[3])).map(([, id, version, date]) => ({ id, version, first: date, date }));
      return freshLists(records, rows, { now })[kind] ?? [];
    },
    package: (id, key = ALL) => q("package", [id, key]),
    history: (id, key = ALL) => q("history", [id, key]), // F29: Version History (core/catalog.js history)
    altSource: (key) => q("altSource", [key]),
    deps: (id, key = ALL) => q("deps", [id, key]), // F18: plain-language dependency problems (core/deps.js)
  };
}

// B568: a screen without waiting for the slowest source. `read()` (through catalog.partial) is asked once the load is
// over or has taken EARLY_READ_MS, again each time more sources land and when it ends; `show(answer)` draws each answer
// that differs from the one drawn. While sources are still out an answer `has` turns down is not drawn (the loading
// rows stay); `alive()` false stops the redraws. -> settles at the first draw.
const EARLY_READ_MS = 150;
function live(read, show, { has = (x) => x?.length > 0, alive = () => true } = {}) {
  return new Promise((resolve, reject) => {
    let over = false, failed = null, drawn = null, wake = () => {};
    const off = catalog.onPartial(() => wake());
    const done = Promise.resolve(catalog.ensure()).catch((e) => { failed = e; }).then(() => { over = true; wake(); });
    const follow = async () => {
      await Promise.race([done, new Promise((r) => setTimeout(r, EARLY_READ_MS))]);
      for (;;) {
        const woke = new Promise((r) => { wake = r; });
        const last = over;
        if (failed && drawn === null) throw failed;
        const got = await read();
        if (drawn !== null && !alive()) return;
        if (last || has(got)) {
          const now = JSON.stringify(got) ?? "";
          if (now !== drawn) { drawn = now; await show(got); resolve(); }
        }
        if (last) return;
        await woke;
      }
    };
    follow().then(resolve, reject).finally(off);
  });
}

// B568: the first answer of `read()` that `has` accepts, or what it says once the load is over.
async function soon(read, has = Boolean) {
  let answer;
  await live(read, (got) => { answer = got; }, { has, alive: () => false });
  return answer;
}

export const catalog = {
  ensure: () => (first = ensure()),
  ensureSource, // B839
  status: (key) => loaded.get(key) ?? null,
  setHidden,
  setHiddenAuthors,
  setBlocked, // F226
  setIgnoredVersions, // F281
  ignoredVersions: () => ({ ...ignoredVersionMap }),
  settleIgnoredVersions: settleIgnoredVersionMap,
  setDevice,
  setFilters, // F382
  setIpaInfo, // F160
  roulette: async (opts) => ask("roulette", [{ ...opts, genres: await noSectionGenres(ask) }]), // F580: genres as Browse's // F154: Tweak Roulette's pool (core/catalog.js roulettePool)
  // B417: package() from what the worker has now, without waiting for a load (a refresh, the launch's) to end; null
  // where it has none yet. Installed's rows open with it and ask package() for the answer that stands.
  peekPackage: (id, key) => Promise.resolve().then(() => getParser().catalog("package", [id, key])).catch(() => null),
  // B562: an installed app's own entry in its source (core/catalog.js appPackage), and peekPackage's form of it.
  // F51, B567: appPackage, changes, installed, upgrades (listReads).
  ...listReads(ask),
  ...pageReads(ask),
  // B567, B568: the same questions, without waiting for a load under way.
  partial: { ...listReads(askWith(false)), ...pageReads(askWith(false)) },
  live,
  soon,
  loading: () => Boolean(running),
  setLoadTimeout: (ms) => { loadTimeout = ms; }, // for tests
  // B567: called while a load is under way, each time more sources' packages arrived; returns unsubscribe.
  onPartial: (f) => { partialListeners.add(f); return () => partialListeners.delete(f); },
  peekAppPackage: (id, name, key) => Promise.resolve().then(() => getParser().catalog("appPackage", [id, name, key])).catch(() => null),
  shows: (id, key) => ask("shows", [id, key]), // B391: a source's featured banners
  liteUsable: (key) => ask("liteUsable", [key]), // F597 (screens/emptysources.js)
  has: (names) => ask("has", [names]),
  aptProblems: (output) => ask("aptProblems", [output]), // N4: apt's refusal in F18's words (Confirm sheet)
  queueInfo: (ids) => ask("queueInfo", [ids]), // N4: { id: { name, restart } } for the install queue
  runInfo: (items) => ask("runInfo", [items]), // F234: links, hashes, sizes and dependencies for the queue run
  setStatus,
  reloadInstalled,
  // Whether there is a status file at all, without loading the sources (the launch badge waits on it).
  hasStatus: () => statusText().then((t) => t != null, () => false),
  statusSource,
  // Called after a refresh filed something new, or the installed list changed; returns unsubscribe.
  onChange: (f) => { changeListeners.add(f); return () => changeListeners.delete(f); },
  // B98: called after a load put new or refreshed sources in the catalog; returns unsubscribe.
  onGenres: (f) => { genreListeners.add(f); return () => genreListeners.delete(f); }, // B644: more apps got their App Store category
  onTvFound: (f) => { tvListeners.add(f); return () => tvListeners.delete(f); }, // F628: open lists read again
  onLoaded: (f) => { loadListeners.add(f); return () => loadListeners.delete(f); },
  onRanking: (f) => { rankingListeners.add(f); return () => rankingListeners.delete(f); }, // B763: ask popular() again
  onLoadFailed: (f) => { failListeners.add(f); return () => failListeners.delete(f); }, // F456
};
