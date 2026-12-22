// An installed app's page, in the sideload app: the Open Links in This App group, for an app whose site links stopped
// opening in it once it was re-signed. The Safari extension (native) sends those links to the app; links.status says
// which apps it knows ({available, apps: {bundleId: [domain, ...]}}) and links.openSettings opens Settings, where the
// extension is turned on. iOS doesn't tell an app whether its Safari extension is on, so the group never claims it is.
// altstore.js shows the group while the app is installed, on a source's page and on a page drawn from the record.
// SPDX-License-Identifier: GPL-3.0-or-later
import { el, grouped } from "../nav/ui.js";
import { detectMode } from "../core/settings.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { slideChange } from "../nav/slide.js";
import { NAME } from "../brand.js";
import { linksOn } from "../core/safarilinks.js";
import { linksRoute } from "./safarilinks.js";

// The group for the app's first known bundle ID in links.status's answer, or null (not available, or not an app it knows).
export function openLinksSection(ids, status, native) {
  if (!status?.available || !status.apps) return null;
  const domains = ids.filter(Boolean).map((id) => status.apps[id]).find((d) => Array.isArray(d) && d.length);
  if (!domains) return null;
  return {
    header: "Open Links in This App",
    // F602: the Set Up page (Settings > Installation & Signing) has the steps; this row opens it
    rows: [{ label: "Set Up Safari Extension", detail: linksOn(status) ? "On" : "Off", href: linksRoute() }],
    footer: `Turn on the ${NAME} extension in Safari's settings, and ${domains[0]} links open here.`,
  };
}

// A slot for altstore.js: slot.show(installed) draws the group or takes it away, sliding after the first draw. Nothing
// outside the sideload app, or when the bridge has no links.status.
export function openLinksSlot(ids, { mode = detectMode(), native = nativeBridge() } = {}) {
  const slot = el("div", "links-slot"); // style.css keeps the groups' gap around it
  let section = null, installed = false, shown = false, drawn = false;
  const draw = () => {
    const want = Boolean(section && installed);
    if (want === shown) return;
    shown = want;
    const put = () => slot.replaceChildren(...(want ? [grouped([section])] : []));
    if (drawn && slot.isConnected) slideChange(slot, put); else put();
    drawn = true;
  };
  slot.show = (on) => { installed = Boolean(on); draw(); };
  slot.ready = mode === "sideload" && hasNativeCall(native)
    ? native.call("links.status").then((s) => { section = openLinksSection(ids, s, native); draw(); }, () => {})
    : Promise.resolve();
  return slot;
}
