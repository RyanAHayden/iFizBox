// Which public jailbreaks work on which iPhone and iOS: Help's Your Device and Jailbreaking groups
// (screens/jailbreakhelp.js). The data is lists.json's `jailbreaks`, so a new jailbreak reaches every app once it is on
// main (core/livelists.js); a fetched file without a good one leaves the app's own in use.
//
//   { "names": { "iPhone17,1": "iPhone 16 Pro" },
//     "tools": [{ name, url (https), detail, footer,
//                 "devices": [{ label?, detail?, models: ["iPhone11"], ios: [["15.0", "18.7.1"], ["26.0", null]] }] }] }
//
// `models` are hw.machine up to the comma, one per chip generation. `ios` ranges are inclusive; null: no last version.
// A device entry with a label and detail also gets a row under its tool.
//
//   parseJailbreaks(v)               -> the checked data, or null when it isn't good
//   supportFor({ machine, ios }, j)  -> { name, ios, tools: [names] }, or null when the model or version is unknown
//
// SPDX-License-Identifier: GPL-3.0-or-later
import { compareVersions } from "./selfupdate.js";

const text = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;
const version = (v) => typeof v === "string" && /^\d{1,2}(\.\d{1,3}){0,2}$/.test(v);
const range = (r) => Array.isArray(r) && r.length === 2 && version(r[0])
  && (r[1] === null || (version(r[1]) && compareVersions(r[0], r[1]) <= 0));
const every = (list, check) => Array.isArray(list) && list.length > 0 && list.every(check);

const device = (d) => every(d?.models, (m) => /^(iPhone|iPad|iPod)\d{1,3}$/.test(m)) && every(d.ios, range)
  && (d.label === undefined || (text(d.label, 40) && text(d.detail, 40)));
const tool = (t) => text(t?.name, 40) && text(t.url, 500) && /^https:\/\/[^\s]+$/i.test(t.url)
  && text(t.detail, 40) && text(t.footer, 200) && every(t.devices, device);

// All or nothing: half a list would call a supported iPhone unsupported.
export function parseJailbreaks(v) {
  if (!every(v?.tools, tool)) return null;
  const names = Object.entries(v.names ?? {}).filter(([k, n]) => /^\w+,\d+$/.test(k) && text(n, 40));
  return { names: Object.fromEntries(names), tools: v.tools };
}

export function supportFor({ machine, ios } = {}, jailbreaks) {
  const model = /^((iPhone|iPad|iPod)\d+),\d+$/.exec(machine ?? "");
  if (!model || !version(ios) || !jailbreaks) return null;
  const works = (d) => d.models.includes(model[1])
    && d.ios.some(([from, to]) => compareVersions(ios, from) >= 0 && (to === null || compareVersions(ios, to) <= 0));
  return { name: jailbreaks.names[machine] ?? model[2], ios,
    tools: jailbreaks.tools.filter((t) => t.devices.some(works)).map((t) => t.name) };
}
