// Help's live part (home.js renderHelp): Your Device (can this iPhone be jailbroken on its iOS, and with what) and
// Jailbreaking (each jailbreak and what it covers), from core/jailbreaks.js. The website can't tell the model, so it has
// no Your Device.
// SPDX-License-Identifier: GPL-3.0-or-later
import { grouped } from "../nav/ui.js";
import { slideChange } from "../nav/slide.js";
import { nativeBridge } from "../native.js";
import { rowIcon } from "../icons/rowicons.js";
import { readLists, onListsChange, JAILBREAKS } from "../core/livelists.js";
import { supportFor } from "../core/jailbreaks.js";

const open = (url) => () => window.open(url, "_blank", "noopener");

export function deviceSections(info, jailbreaks) {
  const s = supportFor(info ?? {}, jailbreaks);
  if (!s) return [];
  const yes = s.tools.length > 0, jailbroken = Boolean(info.jailbreak) && info.jailbreak !== "none";
  const kind = /^iP(hone|ad|od)/.exec(info.machine)[0];
  const rows = [{ label: s.name, subtitle: `iOS ${s.ios}`, detail: yes ? "Supported" : "Not Supported",
    icon: rowIcon(yes ? "canJailbreak" : "cantJailbreak") }];
  if (yes) return [{ header: "Your Device", rows: [...rows, { label: "Works With", detail: s.tools.join(", ") }] }];
  return [{ header: "Your Device", rows, footer: jailbroken
    ? `This ${kind} is jailbroken, but no jailbreak listed here covers iOS ${s.ios}.`
    : `No public jailbreak works on this ${kind} with iOS ${s.ios} yet.` }];
}

export function toolSections(jailbreaks) {
  return (jailbreaks?.tools ?? []).map((t, i) => ({
    header: i ? undefined : "Jailbreaking",
    rows: [{ label: t.name, detail: t.detail, chevron: true, onClick: open(t.url) },
      ...t.devices.filter((d) => d.label).map((d) => ({ label: d.label, detail: d.detail }))],
    footer: t.footer,
  }));
}

// Fills `host`, and again when a newer list comes while the page is open.
export async function fillJailbreaks(host) {
  const [info] = await Promise.all([
    Promise.resolve().then(() => nativeBridge()?.call?.("app.info", {})).catch(() => null), readLists()]);
  const draw = () => slideChange(host, () =>
    host.replaceChildren(grouped([...deviceSections(info, JAILBREAKS), ...toolSections(JAILBREAKS)])));
  draw();
  const off = onListsChange(() => (host.isConnected ? draw() : off()));
}
