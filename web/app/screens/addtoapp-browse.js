// F665b: the group on top of Add to App's page (sideload app): Browse IPAs (the apps in the AltStore sources, with
// search and categories, on My IPAs' Browse pages), Choose from Files and Download from URL. A source app picked, or
// an IPA added, is queued with the tweak in and Confirm opens. The tweak is kept for the app only as long as the app
// is queued or got installed: Clear or Cancel takes it out again.
//
//   data.tweak = { st, info, data }                 what screens/tweaks.js addToApp hands the page
//   const f = browseActions(req.data)               { fits(row), pickRow(row), pickIpa(file, ipas) }
//   addGroup(req, route, { added })                 the group
//   browsePath(path) -> null | { page: "browse" | "all" | "category", value }
//   await dropLeftovers()                           a start after the app closed with one still queued
// SPDX-License-Identifier: GPL-3.0-or-later
import { el, grouped, note, placeholder } from "../nav/ui.js";
import { searchBar, pinned } from "../nav/searchbar.js";
import { showAlert } from "../nav/alert.js";
import { go as navGo } from "../nav/go.js";
import { catalog, ALL } from "../catalog.js";
import { targetsApp } from "../core/tweaks.js";
import { isTvIpa } from "../core/appqueue.js";
import { NAME } from "../brand.js";
import { KEYS } from "../core/storagekeys.js";
import { appQueue } from "../app-queue.js";
import { queueApp } from "./queue.js";
import * as browse from "./browse.js";
import { addGroups, appsOf, matchApp, renderFiltered, installedOf, sharedInstalls, queueLibraryInstall } from "./myipas.js";
import { addDebTo, debName, savedTweaks, saveTweaks, isEncrypted, markEncrypted, lockedAlert, tweakStore } from "./tweaks.js";

export const BROWSE = "browse";
export const BROWSE_IPAS = "Browse IPAs";

export function browsePath(path) {
  if (path[1] !== BROWSE) return null;
  const seg = path[2];
  if (!seg) return { page: "browse" };
  if (seg === "all") return { page: "all" };
  return seg.startsWith("category:") ? { page: "category", value: seg.slice(9) } : null;
}

export const browseTitle = (p) => (p.page === "all" ? "All Apps" : p.page === "category" ? p.value : BROWSE_IPAS);

// A source row's bundle ID (a second app under one ID is listed as "id~name").
export const bundleOfRow = (r) => r.bundle ?? String(r.id).replace(/~.*$/, "");

// The source apps the tweak goes into (every one for an Any App tweak); an Apple TV build takes none.
export const fittingApps = (rows, info) => appsOf(rows).filter((r) => !r.tvos && targetsApp(info, bundleOfRow(r)));

// ---- the tweak, kept while its app is queued ----------------------------------------------------------------------

export const PENDING_KEY = KEYS.addToAppPending; // [{ bundleId, name }]: kept for a queued app not yet installed

function pendingList(storage = globalThis.localStorage) {
  try { const a = JSON.parse(storage?.getItem(PENDING_KEY) ?? "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
function setPending(bundleId, name, on, storage = globalThis.localStorage) {
  const rest = pendingList(storage).filter((p) => p.bundleId !== bundleId || p.name !== name);
  if (on) rest.push({ bundleId, name });
  try { storage?.setItem(PENDING_KEY, JSON.stringify(rest)); } catch { /* private mode */ }
}

// One change to an app's kept tweaks at a time: Cancel on Confirm undoes several at once.
const chains = new Map();
function inTurn(bundleId, f) {
  const p = (chains.get(bundleId) ?? Promise.resolve()).then(f, f);
  chains.set(bundleId, p);
  return p;
}

// Keeps the tweak for the app -> undo(), or null when it was kept already (nothing of ours to take out).
export async function keepTweak(bundleId, st, data, { store = tweakStore, storage } = {}) {
  const name = debName(st);
  const before = await savedTweaks(bundleId, { store });
  await addDebTo(bundleId, st, data, { store });
  if (before.some((x) => x.name === name)) return null;
  setPending(bundleId, name, true, storage);
  const older = before.filter((x) => x.name.startsWith(`${st.package}_`)); // the version addDebTo replaced
  return {
    done() { setPending(bundleId, name, false, storage); },
    undo() {
      return inTurn(bundleId, async () => {
        const now = await savedTweaks(bundleId, { store });
        if (now.some((x) => x.name === name)) await saveTweaks(bundleId, [...now.filter((x) => x.name !== name), ...older], { store });
        setPending(bundleId, name, false, storage);
      });
    },
  };
}

// Follows the queued app: installed by a run (the run clears it) keeps the tweak; taken out of the queue any other way
// (Cancel on Confirm, Clear) takes it out again.
export function watchQueued(id, kept, { queue = appQueue } = {}) {
  if (!kept) return () => {};
  const off = queue.subscribe((e) => {
    if ((e.type !== "clear" && e.type !== "clearAll") || (e.id && e.id !== id) || queue.get(id)) return;
    off();
    Promise.resolve(e.installed ? kept.done() : kept.undo()).catch(() => {});
  });
  return off;
}

// The queue lives in memory: after a restart, a tweak still pending goes unless the app was signed with it.
export async function dropLeftovers({ store = tweakStore, storage = globalThis.localStorage, queue = appQueue, records } = {}) {
  const pending = pendingList(storage);
  if (!pending.length) return;
  let signed;
  try {
    signed = records ? await records() : (await (await import("../native.js")).nativeBridge().call("signing.installed", {}))?.apps ?? [];
  } catch { return; } // can't tell what was installed: leave them
  for (const { bundleId, name } of pending) {
    if (queue.list().some((j) => (j.tweaksOf ?? j.id) === bundleId)) continue;
    const has = signed.some((r) => (r.originalBundleId || r.bundleId) === bundleId && r.tweaks?.includes(name));
    if (!has) {
      const now = await savedTweaks(bundleId, { store });
      if (now.some((x) => x.name === name)) await saveTweaks(bundleId, now.filter((x) => x.name !== name), { store });
    }
    setPending(bundleId, name, false, storage);
  }
}

// ---- what a pick does ----------------------------------------------------------------------------------------------

export function browseActions({ name, works, tweak }, deps = {}) {
  const { alert = showAlert, queue = appQueue, add = queueApp, store = tweakStore, storage,
    pkg = (id, key) => catalog.package(id, key),
    rowJob = async (p) => (await (await import("./altstore.js")).rowAppJob(p, null))?.job ?? null,
    queueIpa = queueLibraryInstall, installed = installedOf, shared = sharedInstalls } = deps;
  const { st, info, data } = tweak;
  let busy = false;
  const once = async (f) => {
    if (busy) return null;
    busy = true;
    try { return await f(); } catch (e) {
      await alert({ title: "Can't Add This Tweak", message: String(e?.message ?? e), buttons: ["OK"] });
      return null;
    } finally { busy = false; }
  };

  async function queueWith(job, keepId) {
    const kept = await keepTweak(keepId, st, data, { store, storage });
    const prev = queue.get(job.id);
    const tweaks = [...(prev?.tweaks ?? []).filter((t) => t.id !== st.package), { id: st.package, name }];
    try { add({ ...job, tweaks, tweaksOf: keepId }, { queue }); } catch (e) { await kept?.undo(); throw e; }
    watchQueued(job.id, kept, { queue });
    return job;
  }

  return {
    fits: (row) => fittingApps([row], info).length > 0,

    // A source app: queued from its source.
    pickRow: (row) => once(async () => {
      const job = await rowJob(await pkg(row.id, row.key));
      if (!job) {
        await alert({ title: "Can't Install", message: `${row.name} has no download ${NAME} can sign.`, buttons: ["OK"] });
        return null;
      }
      return queueWith(job, job.id);
    }),

    // An IPA just added to My IPAs (Files or a URL).
    pickIpa: (file, ipas) => once(async () => {
      const entry = (ipas ?? []).find((e) => e.file === file);
      if (!entry || entry.error) {
        await alert({ title: "Couldn't Add", message: entry?.error || "That IPA isn't in My IPAs.", buttons: ["OK"] });
        return null;
      }
      const app = entry.options?.name || entry.name || entry.file.replace(/\.ipa$/i, "");
      const encrypted = entry.encrypted ?? isEncrypted(entry.bundleId, { storage });
      if (typeof entry.encrypted === "boolean") markEncrypted(entry.bundleId, entry.encrypted, { storage: storage ?? globalThis.localStorage });
      if (encrypted) { await lockedAlert(app, { alert }); return null; }
      if (isTvIpa(entry) || !targetsApp(info, entry.bundleId)) {
        await alert({ title: "Can't Add This Tweak", message: `${name} works in ${works ?? "other apps"}, not in ${app}${isTvIpa(entry) ? " for Apple TV" : ""}.`, buttons: ["OK"] });
        return null;
      }
      const on = await installed(ipas);
      let job = null;
      await queueIpa(entry, { installed: on, shared: await shared(ipas, on), add: (j) => { job = j; } });
      return job ? queueWith(job, entry.bundleId) : null; // Cancel on Replace App?, or no server
    }),
  };
}

// ---- the group and the pages --------------------------------------------------------------------------------------

export function addGroup(req, route, { added, go = navGo } = {}) {
  const [group] = addGroups(false, { jailbreak: false, added });
  group.rows.unshift({ label: BROWSE_IPAS, onClick: () => go({ tab: "installed", path: [route.path[0], BROWSE] }), chevron: true });
  const box = el("div", "addtoapp-add");
  box.append(grouped([group]));
  return box;
}

// Browse IPAs: empty search, All Apps and the categories with apps the tweak fits; typed, those apps.
function renderHome(body, route, req, { go = navGo } = {}) {
  const wait = placeholder("list");
  body.append(wait);
  (async () => {
    await catalog.ensure();
    const all = fittingApps(await catalog.list(ALL, ALL), req.data.tweak.info);
    const cats = [];
    for (const c of await catalog.categories()) {
      const n = fittingApps(await catalog.browse(c.name), req.data.tweak.info).length;
      if (n) cats.push({ name: c.name, n });
    }
    wait.remove();
    if (!all.length) { body.append(note(`No apps in your sources work with ${req.data.name}.`, "empty")); return; }
    const open = (seg) => () => go({ tab: "installed", path: [route.path[0], BROWSE, seg] });
    const home = () => [grouped([{ rows: [{ label: "All Apps", detail: String(all.length), onClick: open("all"), chevron: true }] }]),
      ...(cats.length ? [grouped([{ header: "Categories", rows: cats.map((c) => ({ label: c.name, detail: String(c.n), onClick: open(`category:${c.name}`), chevron: true })) }])] : [])];
    const found = el("div");
    let list = null;
    const results = pinned(body, searchBar({ placeholder: "Search Apps", ariaLabel: "Search apps that fit the tweak", delay: 120,
      onQuery: (t) => {
        const q = t.trim();
        if (!q) { list = null; found.replaceChildren(...home()); return; }
        const rows = all.filter((r) => matchApp(r, q));
        if (!list) {
          found.replaceChildren();
          list = browse.packageList(found, route, [], { letters: false, pick: req.actions.pickRow });
          found.append(list.el, el("p", "empty search-note"));
        }
        list.setItems(rows);
        found.querySelector(".search-note").textContent = rows.length ? "" : "No Results";
      } }));
    found.append(...home());
    results.append(found);
  })().catch((e) => wait.replaceWith(note(e.message)));
}

export function renderBrowse(body, route, req, page) {
  if (page.page === "browse") return renderHome(body, route, req);
  const fetch = async () => {
    const rows = page.page === "all" ? await catalog.list(ALL, ALL) : await catalog.browse(page.value);
    return fittingApps(rows, req.data.tweak.info);
  };
  return renderFiltered(body, route, fetch, page.page === "all" ? "Search All Apps" : `Search ${page.value}`,
    { pick: req.actions.pickRow, empty: `No apps here work with ${req.data.name}.` });
}
