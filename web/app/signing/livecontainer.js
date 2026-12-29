// ---- B800: LiveContainer needs a development certificate, sideload build -----------------------------------------
//
//   await confirmLiveContainer({ keep, native, alert })   before LiveContainer is signed: true when it may go on (the
//                                     profile is Development, or unknown, or the alert got Install Anyway)
//
// The caller has already found that the app is LiveContainer (core/signing.js isLiveContainer).
// SPDX-License-Identifier: GPL-3.0-or-later
import { bridge } from "./common.js";
import { installProfileKind } from "../core/signing.js";
import { storedKeep } from "../core/keepid.js";
import { showAlert } from "../nav/alert.js";

export const LIVECONTAINER_ALERT_TITLE = "LiveContainer Won't Work";
export const liveContainerWarning = (kind) => "LiveContainer needs a development certificate, such as a free Apple ID's. "
  + `This install would use ${/^[AE]/.test(kind) ? "an" : "a"} ${kind} profile.`;

export async function confirmLiveContainer({ keep = storedKeep(), native, alert = showAlert } = {}) {
  let status = null;
  let ascKey = null;
  try {
    status = await bridge(native).call("signing.status", {});
    if (typeof status === "string") status = JSON.parse(status);
  } catch { return true; } // the install says what is wrong
  try { ascKey = await bridge(native).call("asc.key.info", {}); } catch { /* an older shell: no key */ }
  const kind = installProfileKind(status?.identity?.profile, { keep, ascKey: Boolean(ascKey?.keyId) });
  if (!kind || kind === "Development") return true;
  const { index } = await alert({ title: LIVECONTAINER_ALERT_TITLE, message: liveContainerWarning(kind),
    buttons: ["Cancel", "Install Anyway"], cancel: 0 }) || {};
  return index === 1;
}
