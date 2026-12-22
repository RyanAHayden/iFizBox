// An installed app's page, in the sideload app: the group that adds the app's link Shortcut (core/linkshortcuts.js),
// for an app whose site links stopped opening in it once it was re-signed (YouTube). altstore.js puts it under the
// Installed section, shown while the app is installed (so it appears once an install ends), and on a page drawn from
// the record.
// SPDX-License-Identifier: GPL-3.0-or-later
import { el, grouped } from "../nav/ui.js";
import { detectMode } from "../core/settings.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { alertOK, showAlert } from "../nav/alert.js";
import { slideChange } from "../nav/slide.js";
import { linkShortcutFor, addLinkShortcut } from "../core/linkshortcuts.js";

// The group's section for an app by its bundle IDs (installed, original), or null: no Shortcut for it, or not here.
export function linkShortcutSection(ids, { mode = detectMode(), native = nativeBridge(), alert = showAlert } = {}) {
  const entry = linkShortcutFor(...ids);
  if (!entry || mode !== "sideload" || !hasNativeCall(native)) return null;
  let busy = false;
  const onClick = async () => {
    if (busy) return;
    busy = true;
    try { await addLinkShortcut(native, entry); } catch (e) {
      await alertOK("Couldn't Add Shortcut", String(e?.message ?? e), alert);
    } finally { busy = false; }
  };
  return { rows: [{ label: entry.row, onClick }], footer: entry.footer };
}

// A slot for renderApp: slot.show(installed) draws the group or takes it away, sliding (no teleport) after the first draw.
export function linkShortcutSlot(ids, opts = {}) {
  const slot = el("div");
  const section = linkShortcutSection(ids, opts);
  let shown = false, drawn = false;
  slot.show = (installed) => {
    const want = Boolean(section && installed);
    if (want === shown) return;
    shown = want;
    const draw = () => slot.replaceChildren(...(want ? [grouped([section])] : []));
    if (drawn && slot.isConnected) slideChange(slot, draw); else draw();
    drawn = true;
  };
  return slot;
}
