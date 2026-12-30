// F659: Mark as Installed on Apple TV, for an app put on the TV another way (SideDrop), so that its updates are
// offered. A mark is a record in KEYS.appleTv's installs with `marked: true` and no IPA or expiry: screens/appletv.js
// lists it, never re-signs it, and an install from the app replaces it with a normal record.
import { el, grouped } from "../nav/ui.js";
import { showAlert } from "../nav/alert.js";
import { showActionSheet } from "../nav/actionsheet.js";
import { catalog } from "../catalog.js";
import { nativeBridge } from "../native.js";
import { appleTv } from "../core/appletv.js";
import { compareVersions } from "../core/apt.js";
import { uniqueVersions, withKnownPlatforms } from "../core/appbuilds.js";
import { CHANGED, changed, installedOn, readState, tvRows, writeState } from "./appletv.js";
import { MARK_WHICH_TITLE } from "./altstore-marks.js";

export const MARK_LABEL = "Mark as Installed on Apple TV";
export const UNMARK_LABEL = "Mark as Not Installed";

const defaultDeps = () => ({
  tvs: appleTv(nativeBridge()),
  storage: globalThis.localStorage,
  alert: showAlert,
  sheet: showActionSheet,
  rows: async () => {
    await catalog.ensure().catch(() => {});
    return tvRows(await catalog.partial.collection("tvos").catch(() => []));
  },
});

// A TV's records of this app: [[bundle ID, record]]
const recordsOf = (state, tvId, bundleId) => Object.entries(state.installs[tvId] ?? {})
  .filter(([b, r]) => (r.originalBundleId ?? b) === bundleId);

/**
 * -> {marked, markable}: the paired TVs this app is marked on, and those it can be: not marked, and without a copy
 * iFizBox installed that the TV still has (as last seen).
 */
export function markState(state, bundleId) {
  const marked = [], markable = [];
  for (const tv of state.tvs) {
    const records = recordsOf(state, tv.id, bundleId);
    const on = state.apps[tv.id];
    if (records.some(([, r]) => r.marked)) marked.push(tv);
    else if (!records.some(([b]) => !on || on.some((a) => a.bundleID === b))) markable.push(tv);
  }
  return { marked, markable };
}

/**
 * The app's tvOS version numbers, newest first. `only`: nothing of the app is for the iPhone, so an older version
 * whose IPA was never read (no platform) is tvOS's too.
 */
export const tvVersions = (versions, only = false) => uniqueVersions(withKnownPlatforms(versions)
  .filter((v) => only || v.platform === "tvos")).map((v) => v.version).sort((a, b) => compareVersions(b, a));

// Home's line and the TV's row count the updates kept here.
async function recount(tvId, deps) {
  const rows = await deps.rows();
  writeState((s) => { s.updates[tvId] = installedOn(s.apps[tvId], s.installs[tvId], rows).filter((a) => a.update).length; },
    deps.storage);
}

// The only TV, or the one chosen; null for Cancel.
async function which(tvs, title, deps) {
  if (tvs.length === 1) return tvs[0];
  const a = await deps.alert({ title, message: "On which Apple TV?", buttons: [...tvs.map((t) => t.name), "Cancel"],
    cancel: tvs.length });
  return tvs[a.index] ?? null;
}

/**
 * Marks the app as on a TV. `app`: {name, bundleId, row: {id, key}, only, versions()}. The version is what the TV said when
 * it was last seen, else the one picked. -> the record, or null (Cancel).
 */
export async function markOnTv(app, deps = defaultDeps()) {
  const tv = await which(markState(readState(deps.storage), app.bundleId).markable, "Mark as Installed", deps);
  if (!tv) return null;
  let version = readState(deps.storage).apps[tv.id]?.find((a) => a.bundleID === app.bundleId)?.version;
  if (!version) {
    const list = tvVersions(await app.versions(), app.only);
    if (!list.length) return null;
    version = list[await deps.sheet({ title: MARK_WHICH_TITLE, buttons: list })];
    if (!version) return null;
  }
  const record = { originalBundleId: app.bundleId, name: app.name, version, expires: null, id: app.row.id, key: app.row.key,
    marked: true };
  writeState((s) => {
    for (const [b] of recordsOf(s, tv.id, app.bundleId)) delete s.installs[tv.id][b]; // a copy the TV no longer has
    (s.installs[tv.id] ??= {})[app.bundleId] = record;
  }, deps.storage);
  changed();
  await recount(tv.id, deps);
  return record;
}

/** Takes the mark off. -> the TV it was on, or null (Cancel). */
export async function unmarkOnTv(app, deps = defaultDeps()) {
  const tv = await which(markState(readState(deps.storage), app.bundleId).marked, UNMARK_LABEL, deps);
  if (!tv) return null;
  writeState((s) => {
    for (const [b, r] of recordsOf(s, tv.id, app.bundleId)) if (r.marked) delete s.installs[tv.id][b];
  }, deps.storage);
  changed();
  await recount(tv.id, deps);
  return tv;
}

/** The group's rows and footer, or null with no TV to mark or unmark. */
export function markGroup(state, bundleId, { mark, unmark }) {
  const { marked, markable } = markState(state, bundleId);
  const rows = [...(markable.length ? [{ label: MARK_LABEL, onClick: mark }] : []),
    ...(marked.length ? [{ label: UNMARK_LABEL, onClick: unmark }] : [])];
  if (!rows.length) return null;
  return { rows, footer: marked.length
    ? `Its updates are offered on ${marked.map((t) => t.name).join(" and ")}.`
    : "Installed it another way, such as SideDrop? Mark it to get its updates." };
}

/**
 * The app page's group. `app` as markOnTv's, with `allow()` (false: don't mark) and `kept()` (a mark was made).
 * -> (resize) => its node; `resize(slot, change)` slides the page when a later draw changes its height.
 */
export const markSection = (app, deps = defaultDeps()) => (resize = (_, change) => change()) => {
  const box = el("div", "tv-mark");
  let busy = false, placed = false;
  const tap = (act) => async () => {
    if (busy) return;
    busy = true;
    try { await act(); } finally { busy = false; }
  };
  const actions = {
    mark: tap(async () => {
      if ((await app.allow?.()) === false) return;
      if (await markOnTv(app, deps)) await app.kept?.();
    }),
    unmark: tap(() => unmarkOnTv(app, deps)),
  };
  const draw = () => {
    const group = markGroup(readState(deps.storage), app.bundleId, actions);
    box.replaceChildren(...(group ? [grouped([group])] : []));
  };
  draw();
  const redraw = () => {
    if (box.isConnected) placed = true;
    else if (placed) return removeEventListener(CHANGED, redraw);
    resize(box, draw);
  };
  globalThis.addEventListener?.(CHANGED, redraw);
  // a TV paired or forgotten since it was last read
  deps.tvs.list().then((list) => { writeState((s) => { s.tvs = list; }, deps.storage); redraw(); }, () => {});
  return box;
};
