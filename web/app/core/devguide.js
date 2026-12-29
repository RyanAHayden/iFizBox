// F633: the floating guide (native/Sources/GuidePiP.swift, guide.*) for Developer Mode and Trust: the two step lists
// and the Open Settings button that starts the window and opens Settings. The installed sideload app only. Where the
// window isn't supported (the website, an older shell, a phone without picture-in-picture) there is no button, and the
// written steps stay as they are.
//
//   DEV_MODE_GUIDE                  guide.start's steps for turning Developer Mode on
//   trustGuide(email)               the same for trusting the developer of a free Apple ID's apps
//   await guideSupported(native)    whether this shell can show the window
//   await openGuide(native, steps)  starts the window, then opens Settings (also when the window didn't start)
//   await devModeFix(err, native)   {fix: DEV_MODE_FIX, button} for a failed install's alert when the failure is
//                                   Developer Mode's and the window is supported, else null
//   await devModeAlert(alert, why, err, native)  a failed install's alert: why's title and message, with that button
import { developerModeFailure } from "./installroute.js";
import { detectMode } from "./settings.js";

export const OPEN_SETTINGS = "Open Settings";
export const DEV_MODE_FIX = "devmode";
export const SETTINGS_URL = "App-prefs:";

// One step: the Settings page's title, its rows (only the marked one's text is drawn, "" rows are placeholders that
// put it about where iOS has it) and what to do.
const step = (header, rows, mark, caption) => ({ header, rows, mark, caption });

// SETTINGS_URL opens Settings on whatever page it was left on, and iOS 27 has no link to its first one (a path or
// root= lands on the Apps list), so both lists begin by going back there.
const BACK = step("On another page?", ["‹ Back"], 0, "Tap ‹ back to Settings");

export const DEV_MODE_GUIDE = [
  BACK,
  step("Settings",["", "", "Privacy & Security"], 2, "Tap Privacy & Security"),
  step("Privacy & Security", ["", "", "Developer Mode"], 2, "Tap Developer Mode"),
  step("Developer Mode", ["Developer Mode"], 0, "Turn it on"),
  step("Developer Mode", ["Restart"], 0, "Tap Restart"),
];

export function trustGuide(email = "") {
  const developer = email ? `Apple Development: ${email}` : "Your Apple ID";
  return [
    BACK,
    step("Settings", ["", "", "General"], 2, "Tap General"),
    step("General", ["", "", "VPN & Device Management"], 2, "Tap VPN & Device Management"),
    step("VPN & Device Management", ["", developer], 1, "Tap the developer"),
    step(developer, ["Trust"], 0, "Tap Trust"),
  ];
}

export async function guideSupported(native) {
  if (!native?.call) return false;
  try { return (await native.call("guide.status"))?.supported === true; } catch { return false; } // an older shell
}

export async function openGuide(native, steps, extra = {}) { // extra: more of guide.start's params (F631's tag)
  // Started first: iOS starts the window only while the app is in front.
  try { await native.call("guide.start", { steps, ...extra }); } catch { /* no window: Settings opens all the same */ }
  try { await native.call("app.openURL", { url: SETTINGS_URL }); } catch { /* the written steps were just read */ }
}

export async function devModeFix(err, native, { mode = detectMode() } = {}) {
  if (mode !== "sideload" || !developerModeFailure(err) || !(await guideSupported(native))) return null;
  return { fix: DEV_MODE_FIX, button: OPEN_SETTINGS };
}

export async function devModeAlert(alert, why, err, native, opts) {
  const fix = await devModeFix(err, native, opts);
  const { index } = await alert({ title: why.title, message: why.message,
    ...(fix ? { buttons: ["OK", fix.button], cancel: 0 } : { buttons: ["OK"] }) }) || {};
  if (fix && index === 1) await openGuide(native, DEV_MODE_GUIDE);
}
