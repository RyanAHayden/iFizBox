// Settings > Installation & Signing > Open Links in Apps (installation/links), sideload build: the Set Up page for the
// Safari extension that opens links in re-signed apps (core/safarilinks.js has the rules). Built like This iPhone's
// Set Up: done steps checked, the next one opens Settings.
// SPDX-License-Identifier: GPL-3.0-or-later
import { grouped, el } from "../nav/ui.js";
import { format, settingsRoute } from "../router.js";
import { KEYS } from "../core/storagekeys.js";
import { go } from "../nav/go.js";
import { showAlert } from "../nav/alert.js";
import { rowIcon } from "../icons/rowicons.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { detectMode } from "../core/settings.js";
import { createSwitch } from "../nav/switch.js";
import { linksStatus, openLinkSettings, linksOn, linksSteps, LINKS_SETUP_FOOTER, LINKS_ON_FOOTER, BANNER_LABEL, BANNER_FOOTER, bannerOn, setBanner } from "../core/safarilinks.js";

export const LINKS_SUB = "links";
export const linksRoute = () => format(settingsRoute(["installation", LINKS_SUB]));
const STEP_ICON = { turnOn: "cellular", allow: "cellular" };

// The page's groups from links.status's answer; `open` opens Settings.
export function linksGroups(st, open = () => {}) {
  const steps = linksSteps(st);
  const on = linksOn(st);
  return [{ key: "setup", header: "Set Up", rows: steps.map((p) => ({ label: p.label, subtitle: p.subtitle, icon: rowIcon(STEP_ICON[p.key]),
    ...(p.done ? { checked: true } : p.next ? { onClick: open, chevron: true } : {}) })), footer: on ? LINKS_ON_FOOTER : LINKS_SETUP_FOOTER }];
}

// F604: the Open Banner switch in a group of its own, with its one-line footer. Toggling writes through links.setBanner.
export function bannerGroup(st, native, { label = BANNER_LABEL, footer = BANNER_FOOTER } = {}) {
  const sw = createSwitch({ label, checked: bannerOn(st), onToggle: (on) => { setBanner(native, on).catch(() => {}); } });
  const g = grouped([{ rows: [{ label }], footer }]);
  g.querySelector(".cell-inner")?.append(sw);
  return g;
}

// Draws the page into `el`, and again when the app comes back from Settings.
export async function drawLinks(el, { native = nativeBridge() } = {}) {
  const draw = async () => {
    const st = await linksStatus(native);
    const open = () => openLinkSettings(native).catch(() => {});
    el.replaceChildren(grouped(linksGroups(st, open)), bannerGroup(st, native));
  };
  await draw();
  const doc = globalThis.document;
  if (doc?.addEventListener) {
    const again = () => { if (doc.visibilityState !== "hidden" && el.isConnected) draw(); };
    doc.addEventListener("visibilitychange", again);
    globalThis.addEventListener?.("focus", again);
  }
}

// F603: after an install, once per app: offers the Set Up page for an app whose site the extension can open in it (an
// applinks domain in links.status's map) while Safari has never asked for the map. Nothing in the jailbreak build, without
// the extension or when it's on. Every answer is remembered per app (storage key KEYS.linksAsked, a list of bundle IDs),
// so Not Now doesn't ask again; the Set Up page in Settings and on the app's page stay.
export const LINKS_ASKED_KEY = KEYS.linksAsked;
const askedList = (storage) => { try { const v = JSON.parse(storage?.getItem(LINKS_ASKED_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
export async function askOpenLinks(rows, { mode = detectMode(), native = nativeBridge(), storage = globalThis.localStorage, alert = showAlert,
  open = go } = {}) {
  if (mode !== "sideload" || !hasNativeCall(native)) return [];
  const st = await linksStatus(native);
  if (!st.available || linksOn(st)) return [];
  const asked = new Set(askedList(storage));
  const todo = [];
  for (const r of rows ?? []) {
    const id = r.bundleId ?? r.id;
    if (r.state !== "installed" || r.mode === "remove" || !id || asked.has(id) || todo.some((t) => t.id === id)) continue;
    if (Array.isArray(st.apps?.[id]) && st.apps[id].length) todo.push({ id, name: r.name || id });
  }
  const shown = [];
  for (const { id, name } of todo) {
    // the extension turns on while the alerts wait: the first answer of Set Up ends the asking
    asked.add(id);
    try { storage?.setItem(LINKS_ASKED_KEY, JSON.stringify([...asked])); } catch { /* no storage: asked again next time */ }
    shown.push(id);
    const { index } = await alert({ title: `Open ${name} Links in ${name}?`, message: "This needs a Safari extension. Set it up once, and links to the app's website open in the app.",
      buttons: ["Not Now", "Set Up"], cancel: 0, colors: { 1: "green" } }); // green is the recommended button (bold in the shell's alert)
    if (index === 1) { open(linksRoute()); break; }
  }
  return shown;
}

// F605: once ever, on the first launch of a build with the extension: one alert about the apps already installed (apps
// signed by iFizBox whose site the extension can open), naming up to three. Set Up opens the page; Not Now is remembered.
// Either way those apps join the asked list, so askOpenLinks doesn't ask about them again. Not asked when the extension is
// on, in the jailbreak build, or with no such app (then it asks again at the next launch, till an app or the extension shows).
export const nameList = (names) => names.length <= 3 ? (names.length < 3 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names[2]}`)
  : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
export async function askOpenLinksExisting({ mode = detectMode(), native = nativeBridge(), storage = globalThis.localStorage, alert = showAlert,
  open = go } = {}) {
  if (mode !== "sideload" || !hasNativeCall(native)) return null;
  try { if (storage?.getItem(KEYS.linksAskedExisting)) return null; } catch { return null; }
  const st = await linksStatus(native);
  if (!st.available || linksOn(st)) return null;
  let signed = [];
  try { signed = (await native.call("signing.installed", {}))?.apps ?? []; } catch { return null; }
  const found = new Map();
  for (const a of signed) {
    const id = a?.bundleId;
    if (id && !found.has(id) && Array.isArray(st.apps?.[id]) && st.apps[id].length) found.set(id, a.name || id);
  }
  if (!found.size) return null;
  const asked = new Set(askedList(storage));
  for (const id of found.keys()) asked.add(id);
  try {
    storage?.setItem(LINKS_ASKED_KEY, JSON.stringify([...asked]));
    storage?.setItem(KEYS.linksAskedExisting, "1");
  } catch { /* no storage: asked again next launch */ }
  const names = [...found.values()];
  const { index } = await alert({ title: "Open Links in Your Apps?", message: `${nameList(names)} can open their websites' links in the app. This needs a Safari extension. Set it up once.`,
    buttons: ["Not Now", "Set Up"], cancel: 0, colors: { 1: "green" } });
  if (index === 1) open(linksRoute());
  return names;
}

// The row under Installation & Signing: Open Links in Apps, its detail On / Off. Empty (no group) outside the sideload
// app or without the extension. slot.refresh() reads again.
// F609: with the extension, the Open banner switch sits in its own group right under it (same setting as the page's).
export const SETTINGS_BANNER_LABEL = "Open in App Banners";
export const SETTINGS_BANNER_FOOTER = "Off, no banner on any site; links still open the app on the first tap.";
export function linksRowSlot({ mode = detectMode(), native = nativeBridge() } = {}) {
  const slot = el("div", "links-row-slot");
  let key = null;
  slot.refresh = async () => {
    if (mode !== "sideload" || !hasNativeCall(native)) return;
    const st = await linksStatus(native);
    const next = st.available ? `${linksOn(st) ? "On" : "Off"}/${bannerOn(st)}` : null;
    if (next === key) return;
    key = next;
    slot.replaceChildren(...(next ? [grouped([{ rows: [{ label: "Open Links in Apps", detail: next.split("/")[0], href: linksRoute(), icon: rowIcon("otherLinks") }] }]),
      bannerGroup(st, native, { label: SETTINGS_BANNER_LABEL, footer: SETTINGS_BANNER_FOOTER })] : []));
  };
  slot.ready = slot.refresh();
  return slot;
}
