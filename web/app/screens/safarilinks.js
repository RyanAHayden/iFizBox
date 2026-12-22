// Settings > Installation & Signing > Open Links in Apps (installation/links), sideload build: the Set Up page for the
// Safari extension that opens links in re-signed apps (core/safarilinks.js has the rules). Built like This iPhone's
// Set Up: done steps checked, the next one opens Settings.
// SPDX-License-Identifier: GPL-3.0-or-later
import { grouped, el } from "../nav/ui.js";
import { format, settingsRoute } from "../router.js";
import { rowIcon } from "../icons/rowicons.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { detectMode } from "../core/settings.js";
import { linksStatus, openLinkSettings, linksOn, linksSteps, LINKS_SETUP_FOOTER, LINKS_ON_FOOTER } from "../core/safarilinks.js";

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

// Draws the page into `el`, and again when the app comes back from Settings.
export async function drawLinks(el, { native = nativeBridge() } = {}) {
  const draw = async () => {
    const st = await linksStatus(native);
    const open = () => openLinkSettings(native).catch(() => {});
    el.replaceChildren(grouped(linksGroups(st, open)));
  };
  await draw();
  const doc = globalThis.document;
  if (doc?.addEventListener) {
    const again = () => { if (doc.visibilityState !== "hidden" && el.isConnected) draw(); };
    doc.addEventListener("visibilitychange", again);
    globalThis.addEventListener?.("focus", again);
  }
}

// The row under Installation & Signing: Open Links in Apps, its detail On / Off. Empty (no group) outside the sideload
// app or without the extension. slot.refresh() reads again.
export function linksRowSlot({ mode = detectMode(), native = nativeBridge() } = {}) {
  const slot = el("div", "links-row-slot");
  let key = null;
  slot.refresh = async () => {
    if (mode !== "sideload" || !hasNativeCall(native)) return;
    const st = await linksStatus(native);
    const next = st.available ? (linksOn(st) ? "On" : "Off") : null;
    if (next === key) return;
    key = next;
    slot.replaceChildren(...(next ? [grouped([{ rows: [{ label: "Open Links in Apps", detail: next, href: linksRoute(), icon: rowIcon("otherLinks") }] }])] : []));
  };
  slot.ready = slot.refresh();
  return slot;
}
