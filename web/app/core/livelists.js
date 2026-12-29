// F645: the curated lists as data (web/app/lists.json), kept current without a release: the copy the app came with, or
// a newer one the Worker reads from main (worker/src/lists.js, GET /api/lists.json). As core/tweakindexfile.js, the
// Tweak Index's file. A list only says what is offered: it never adds or removes a source the user has.
//
//   { "v": 1, "updated": "YYYY-MM-DD", "checked": "…", "directoryChecked": "…",
//     "recommended": [entry], "directory": [entry], "curated": [entry] }
//
// `curated` is Home's More Sources page (screens/home.js): flat APT repos, `why` the row's subtitle. A file with no
// good one there keeps the bundled file's.
//
// F646: the file also carries safety entries, all optional, each list ADDED to the one the app's code ships
// (core/warnings.js, core/malicious.js MALWARE_IPAS, core/ios-exposure.js, core/safe-sources.js) and never replacing
// it: a fetched file can't remove a warning or a block. The entries of the bundled file and the one in use are both kept;
// a later file may take back only what was fetched. Change `updated` when you add one. A bad entry is ignored.
//
//   "warnings":    [{ host, reason, link }]                                piracy sources: Source Warning
//   "malware":     [{ bundleId?, versions?, sha256?, name, reason, link? }]  refused before signing; bundleId or sha256
//   "exploitable": [{ id, name, cve, from, through, fixed, link }]         iOS versions; no patch packages from here
//   "knownSafe":   [{ url, name, reason, link }]                           never for a source that has a warning
//
// The root helper deletes only the names built into it, so known-malware tweak files (core/known-malware.js) are not here.
//
// An entry is core/recommended.js's: { kind: "source", url (https), name, why, tag?, identifier?, own?, jailbreak?,
// for? }; "{name}" in `why` is the app's name. Change `updated` with the list: a file dated before the one in use is
// ignored. Fields not named here are ignored, and an entry that isn't good or whose URL is on the piracy list is
// dropped, so an old app keeps working with a newer file.
//
//   RECOMMENDED, DIRECTORY, CURATED, CHECKED, DIRECTORY_CHECKED   the lists in use, changed in place when a newer file comes
//   parseLists(text, { now })    a checked file, or null: too big, not JSON, another `v`, nothing recommended, or
//                                (with `now`, ms) dated in the future
//   createLists({ bundled, store, get, url, enabled, now })
//     await l.read()     the newest good one of the bundled and the kept copy (null: neither), and a check started in
//                        the background (REFRESH_MS apart, RETRY_MS after a failed one; none when `enabled()` is false)
//     await l.refresh()  -> true when a different list came (kept for the next launch, l.onChange told)
//   await readLists()           this page's: the lists in use, never waiting for the network
//   onListsChange(f)            told each time the lists in use change
//   useLists(file)              puts a parsed file in use (createLists' onChange; this page's does it itself)
//   KNOWN_SAFE_LIVE             the Known Safe entries in use (core/safe-sources.js)
//
// SPDX-License-Identifier: GPL-3.0-or-later
import { DOMAIN, NAME } from "../brand.js";
import { KEYS } from "./storagekeys.js";
import { bundledWarning, sourceWarning, setLiveWarnings } from "./warnings.js";
import { setLiveMalware } from "./malicious.js";
import { setLiveExploits } from "./ios-exposure.js";
import { compareVersions } from "./selfupdate.js";

export const LISTS_PATH = "/api/lists.json";
export const FILE_NAME = "lists.json";
export const FILE_MAX = 64 * 1024;
export const REFRESH_MS = 6 * 3600 * 1000, RETRY_MS = 10 * 60 * 1000, FETCH_MS = 20 * 1000;
const FUTURE_MS = 2 * 86400 * 1000;

const text = (v, max = 500) => typeof v === "string" && v.length > 0 && v.length <= max;

function entry(e) {
  if (e?.kind !== "source" || !text(e.name, 60) || !text(e.why) || !text(e.url) || !/^https:\/\/[^\s]+$/i.test(e.url)) return null;
  if (bundledWarning(e.url)) return null; // the file's own and fetched warnings: useLists
  const out = { kind: "source", name: e.name, url: e.url, why: e.why.replaceAll("{name}", NAME) };
  if (text(e.tag, 20)) out.tag = e.tag;
  if (text(e.identifier, 200)) out.identifier = e.identifier;
  if (e.own === true) out.own = true;
  if (e.jailbreak === true) out.jailbreak = true;
  if (Array.isArray(e.for)) out.for = e.for.filter((j) => text(j, 30));
  return out;
}
const entries = (list) => list.map(entry).filter(Boolean);

// ---- F646: safety entries ----------------------------------------------------------------------------------------------

const https = (v) => text(v) && /^https:\/\/[^\s]+$/i.test(v);
const version = (v) => typeof v === "string" && /^\d{1,2}(\.\d{1,3}){0,2}$/.test(v);

function warning(e) {
  const host = text(e?.host, 200) ? e.host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "") : "";
  if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(host) || !text(e.reason) || !https(e.link)) return null;
  return { host, reason: e.reason, link: e.link };
}

function malware(e) {
  if (!e || !text(e.name, 60) || !text(e.reason)) return null;
  const { bundleId = null, sha256 = null, versions = null, link = null } = e;
  if (bundleId === null && sha256 === null) return null;
  if (bundleId !== null && !text(bundleId, 200)) return null;
  if (sha256 !== null && !(typeof sha256 === "string" && /^[0-9a-f]{64}$/i.test(sha256))) return null;
  if (versions !== null && !(Array.isArray(versions) && versions.every((v) => text(v, 64)))) return null;
  if (link !== null && !https(link)) return null;
  return { name: e.name, reason: e.reason, link, ...(bundleId ? { bundleId } : {}), ...(sha256 ? { sha256: sha256.toLowerCase() } : {}), ...(versions ? { versions } : {}) };
}

function exploit(e) {
  if (!e || !text(e.id, 60) || !text(e.name, 60) || !https(e.link)) return null;
  if (!version(e.from) || !version(e.through) || !version(e.fixed)) return null;
  if (compareVersions(e.from, e.through) > 0 || compareVersions(e.fixed, e.through) <= 0) return null;
  const cve = typeof e.cve === "string" && /^CVE-\d{4}-\d+$/.test(e.cve) ? e.cve : null;
  return { id: e.id, name: e.name, cve, from: e.from, through: e.through, fixed: e.fixed, link: e.link, patches: [] };
}

function safe(e) {
  if (!e || !https(e.url) || !text(e.name, 60) || !text(e.reason) || !https(e.link)) return null;
  return { url: e.url, name: e.name, reason: e.reason.replaceAll("{name}", NAME), link: e.link };
}

const SAFETY = { warnings: warning, malware, exploitable: exploit, knownSafe: safe };
const safety = (f) => Object.fromEntries(Object.entries(SAFETY).map(([k, check]) => [k, Array.isArray(f[k]) ? f[k].map(check).filter(Boolean) : []]));
// Both files' safety entries, each once.
const both = (a, b) => Object.fromEntries(Object.keys(SAFETY).map((k) => [k, [...new Map([...a[k], ...b[k]].map((e) => [JSON.stringify(e), e])).values()]]));

export function parseLists(json, { now = null } = {}) {
  if (typeof json !== "string" || json.length > FILE_MAX) return null;
  let f;
  try { f = JSON.parse(json); } catch { return null; }
  if (f?.v !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(f.updated) || !Array.isArray(f.recommended) || !Array.isArray(f.directory)) return null;
  if (now !== null && f.updated > new Date(now + FUTURE_MS).toISOString().slice(0, 10)) return null;
  const recommended = entries(f.recommended);
  if (!recommended.length) return null;
  return {
    updated: f.updated, checked: String(f.checked ?? ""), directoryChecked: String(f.directoryChecked ?? ""),
    recommended, directory: entries(f.directory), curated: Array.isArray(f.curated) ? entries(f.curated) : [],
    ...safety(f),
  };
}

// The newer of two parsed files; the second on the same date (the one that came from main).
const newest = (a, b) => (!b || (a && a.updated > b.updated) ? a : b);

export function createLists({ bundled, store, get = (u, o) => globalThis.fetch(u, o), url = `https://${DOMAIN}${LISTS_PATH}`, enabled = () => true, now = Date.now }) {
  let current = null, currentText = "", shipped = null, loading = null, refreshing = null, asked = 0, tried = -Infinity;
  const listeners = new Set();
  const take = (parsed, json) => {
    const file = !shipped ? parsed
      : { ...parsed, ...both(shipped, parsed), curated: parsed.curated.length ? parsed.curated : shipped.curated };
    const changed = JSON.stringify(file) !== JSON.stringify(current);
    current = file;
    currentText = json;
    if (changed) for (const l of [...listeners]) { try { l(file); } catch { /* one listener's error stops no other */ } }
    return changed;
  };

  function load() {
    return (loading ??= (async () => {
      const own = await Promise.resolve().then(() => bundled()).catch(() => null);
      let kept = null;
      try { kept = store.get(); } catch { /* private mode */ }
      const mine = parseLists(own), last = parseLists(kept?.text);
      if (last && Number(kept.asked) <= now()) asked = Number(kept.asked) || 0;
      const best = newest(mine, last);
      shipped = mine;
      if (best) take(best, best === last ? kept.text : own);
    })());
  }

  async function fetchLists() {
    tried = now();
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const timer = setTimeout(() => ac?.abort(), FETCH_MS);
    timer?.unref?.();
    try {
      const r = await get(typeof url === "function" ? url() : url, { credentials: "omit", referrerPolicy: "no-referrer", ...(ac ? { signal: ac.signal } : {}) });
      if (!r?.ok || Number(r.headers?.get?.("content-length") || 0) > FILE_MAX) return false;
      const json = await r.text();
      const file = parseLists(json, { now: now() });
      if (!file) return false;
      asked = now();
      // the Worker's deployed copy (GitHub down) may lag main under the same date: only a later date is taken from it
      const lags = r.headers?.get?.("x-deployed-copy") && current && file.updated <= current.updated;
      const changed = !lags && newest(current, file) === file && take(file, json);
      try { store.put({ text: currentText, asked }); } catch { /* no room: fetched again next launch */ }
      return changed;
    } catch { return false; } finally { clearTimeout(timer); }
  }

  async function refresh() {
    await load();
    if (!enabled()) return false;
    if (refreshing) return refreshing;
    if (now() - asked < REFRESH_MS || now() - tried < RETRY_MS) return false;
    return (refreshing ??= fetchLists().finally(() => { refreshing = null; }));
  }

  return {
    async read() {
      await load();
      refresh();
      return current;
    },
    refresh,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}

// ---- this page's lists -----------------------------------------------------------------------------------------------

export const RECOMMENDED = [], DIRECTORY = [], CURATED = [], KNOWN_SAFE_LIVE = [];
export let CHECKED = "", DIRECTORY_CHECKED = "";
const inUse = new Set();
export function useLists(file) {
  setLiveWarnings(file.warnings); // first: a warned source is not offered
  setLiveMalware(file.malware);
  setLiveExploits(file.exploitable);
  const unwarned = (list) => list.filter((e) => !sourceWarning(e.url));
  RECOMMENDED.splice(0, RECOMMENDED.length, ...unwarned(file.recommended));
  DIRECTORY.splice(0, DIRECTORY.length, ...unwarned(file.directory));
  CURATED.splice(0, CURATED.length, ...unwarned(file.curated));
  KNOWN_SAFE_LIVE.splice(0, KNOWN_SAFE_LIVE.length, ...file.knownSafe);
  CHECKED = file.checked;
  DIRECTORY_CHECKED = file.directoryChecked;
  for (const l of [...inUse]) { try { l(file); } catch { /* one listener's error stops no other */ } }
}

// Node (tests, the tools) reads the bundled file at once, so the lists are there on import. A page reads it just after:
// no top-level await, which older WebKit gets wrong in a module graph.
const node = typeof globalThis.process?.versions?.node === "string";
const bundledUrl = new URL(`../${FILE_NAME}`, import.meta.url);
const onDisk = node ? globalThis.process.getBuiltinModule("node:fs").readFileSync(bundledUrl, "utf8") : null;
if (node) useLists(parseLists(onDisk));

// The app asks brand.js DOMAIN; a website its own server (ifizbox.com or a self-hosted one).
export function listsUrl(loc = globalThis.location) {
  return /^https?:$/.test(loc?.protocol ?? "") ? new URL(LISTS_PATH, loc.href).href : `https://${DOMAIN}${LISTS_PATH}`;
}

const page = createLists({
  bundled: async () => {
    if (node) return onDisk;
    const r = await fetch(bundledUrl.href);
    return r.ok ? r.text() : null;
  },
  store: {
    get: () => JSON.parse(globalThis.localStorage?.getItem(KEYS.lists) ?? "null"),
    put: (v) => globalThis.localStorage?.setItem(KEYS.lists, JSON.stringify(v)),
  },
  url: () => listsUrl(),
  enabled: () => !node, // tests make their own
});
page.onChange(useLists);

export const readLists = () => page.read();
export const onListsChange = (f) => { inUse.add(f); return () => inUse.delete(f); };
if (!node) readLists();
