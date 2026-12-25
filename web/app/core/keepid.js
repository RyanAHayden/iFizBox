// F237: Keep Bundle IDs (R25's verdict, journal/2026-11-18-r25-keep-bundle-id). On by default: a signed app keeps its
// own bundle ID in Info.plist and only its entitlements (application-identifier, keychain group) carry the
// profile's App ID, so it replaces the original rather than sitting beside it, and with an Ad Hoc profile that has
// Push it gets its own notifications. Off: the old way, the app becomes a separate copy under the user's ID.
// Pure: the settings row (core/settings.js keepBundleId), Custom Install (signing-sheet.js), signing-client.js and
// the guide (screens/guides.js "keep-bundle-id") read it.
//
//   keepOn(get)                              the global setting from settings.get (absent: on)
//   storedKeep(storage) / withKeep(params)   the same from localStorage; bridge params with keepBundleId: false
//                                            added when it's off (a job's own choice wins)
//   profileFacts(p)                          { appId, push, kind, wildcard } from signing.status's profile, a
//                                            signing.inspect answer, or the website's parseProfile + profileInfo
//   keepPlan(profile, bundleId, { keep })    { keep, bundleId (Info.plist), entitlementsId, notes: [note] }
//   profileNotes(profile, { keep, name, bundleId })  what the profile can't do the new way, or the old way's warning
//   notifyNote(info, { keep, name })         App Groups or Communication Notifications the app asks for and the profile has
//                                            none of (F413), from a signing.inspect answer; null when there is nothing to say
//   originalNote(name, { installed, ours })  the original (same ID) is on the phone and would be replaced
//   checksOwnId / refusesKept / keepDefault  apps that run only under their own App ID (B662b): Custom Install
//                                            starts their switch off when the profile is for another App ID
//   OLD_WAY_ALERT                            the alert that turning Keep Bundle IDs off shows first
//   siteSigned / rememberSiteSigned / resignNote / installWarningText   the website's warnings before it signs and
//                                            installs an app (F334, signing/browser.js)
// A note: { id, text, guide } (guide: link to the guide, GUIDE_ROUTE).
// SPDX-License-Identifier: GPL-3.0-or-later
import { targetBundleId, IFIZBOX_ID } from "./websign.js";
import { KEYS } from "./storagekeys.js";
import { NAME } from "../brand.js";

export const KEEP_KEY = "keepBundleId";
export const GUIDE_ID = "keep-bundle-id";
export const GUIDE_ROUTE = ["guides", GUIDE_ID];
export const GUIDE_LINK = "How to Get Notifications";

export const keepOn = (get) => {
  try { return (typeof get === "function" ? get(KEEP_KEY) : undefined) !== false; } catch { return true; }
};

// The same setting straight from storage (core/settings.js keeps it at ifizbox.keepBundleId as "true"/"false"), for
// signing-client.js, which has no settings object.
export const storedKeep = (storage = globalThis.localStorage) => {
  try { return storage?.getItem?.(KEYS.keepBundleId) !== "false"; } catch { return true; }
};

// Bridge params with Keep Bundle IDs: the job's own choice (Custom Install's switch) wins, else the global setting.
// Only false is sent: the signers keep the ID when the key is absent.
export function withKeep(params, keep = storedKeep()) {
  const p = { ...(params ?? {}) };
  if (typeof p[KEEP_KEY] === "boolean") return p;
  if (keep === false) p[KEEP_KEY] = false;
  return p;
}

const wildcardId =(appId) => appId === "*" || String(appId ?? "").endsWith(".*");

export function profileFacts(p) {
  if (!p || typeof p !== "object") return null;
  const appId = String(p.appId ?? p.profileAppId ?? ""); // signing.inspect: profileAppId
  const push = typeof p.push === "string" && p.push ? p.push : null;
  // signing.status / signing.inspect send kind or profileKind; the website's parseProfile has getTaskAllow
  const kind = p.kind || p.profileKind || (p.allDevices ? "Enterprise" : p.getTaskAllow ? "Development" : p.devices ? "Ad Hoc" : null);
  return { appId, push, kind: kind || null, wildcard: typeof p.wildcard === "boolean" ? p.wildcard : wildcardId(appId) };
}

const appName = (name) => String(name ?? "").trim() || "The app";

export const OLD_WAY_TEXT = (name, as) => `${appName(name)} becomes a separate copy under your ID${as ? ` (${as})` : ""}, beside the original. `
  + "Its notifications won't work, and sign-in, iCloud or data it shares with its other apps may not.";

export const OLD_WAY_ALERT = {
  title: "Use Your Own Bundle ID?",
  message: "Each app you sign becomes a separate copy under your ID, beside the original. Its notifications won't work, "
    + "and sign-in, iCloud or data shared with its other apps may not. Apps you signed before keep the way they were signed.",
  buttons: ["Cancel", "Use My ID"],
};

// What this profile can't do when the ID is kept; the old way's warning when it isn't. R25: every kind still installs
// with the ID kept (iOS's installer never compares application-identifier with the bundle ID), so none falls back.
// `bundleId`: the app's own ID, when known (B662a: a profile for another App ID gets the other-id note).
export function profileNotes(profile, { keep = true, name = "", as = "", bundleId = "" } = {}) {
  const f = profileFacts(profile);
  if (!keep) return [{ id: "old-way", text: OLD_WAY_TEXT(name, as), guide: false }];
  if (!f) return [];
  const who = String(name ?? "").trim() || "the app";
  if (f.wildcard) {
    return [{ id: "wildcard", guide: true,
      text: `Your profile is a wildcard (${f.appId || "*"}), which Apple won't give Push: ${who} keeps its ID but won't get notifications.` }];
  }
  const notes = [];
  if (f.kind === "Development" || f.push === "development") {
    notes.push({ id: "development", guide: true,
      text: "Your profile is a development one: notifications come only from Apple's test servers, which apps' own servers don't use. An Ad Hoc profile gets the real ones." });
  } else if (!f.push) {
    notes.push({ id: "no-push", guide: true,
      text: `Your profile's App ID (${f.appId}) doesn't have Push Notifications: ${who} keeps its ID but won't get notifications.` });
  }
  // B227: each app gets a keychain group of its own first (TEAM.<its ID>); only the profile's App Groups folders are shared
  notes.push({ id: "one-app", guide: false,
    text: `Your profile's App ID (${f.appId}) covers every app's notifications. Each app keeps its own keychain, but apps signed with it share the profile's App Groups folders, so data they keep there can mix. Make an App ID per app only to keep those apart.` });
  // B662a: some apps read their own signature's App ID at launch and refuse to run when it isn't theirs (iOS's
  // installer doesn't mind, so R25 saw them install); the old way or a wildcard profile gives them their own.
  if (bundleId && f.appId && f.appId !== bundleId) {
    notes.push({ id: "other-id", guide: false,
      text: `If ${who} says it's signed for another app, sign it again with Keep Bundle ID off or a wildcard profile.` });
  }
  return notes;
}

// F413: an app that hands its notifications to a notification service extension reads them back through App Groups and
// may need Communication Notifications: signed with Push alone, only its badges come. Null unless the app's own
// signature asks for one, it has that extension, and a profile with real Push has none of it: profileNotes speaks for
// the other profiles. signing.inspect's `missing` is keys the profile doesn't have; App Groups can also be there and
// empty (profileGroups; an older shell doesn't send it).
const APP_GROUPS = "com.apple.security.application-groups";
const COMMUNICATION = "com.apple.developer.usernotifications.communication";
const SERVICE_EXTENSION = "com.apple.usernotifications.service";

export function notifyNote(info, { keep = true, name = "" } = {}) {
  const f = profileFacts(info);
  if (!keep || !f || f.wildcard || f.kind === "Development" || f.push !== "production") return null;
  if (!(info.app?.extensions ?? []).some((x) => x?.point === SERVICE_EXTENSION)) return null;
  const ents = info.app.entitlements ?? {}, missing = info.missing ?? [];
  const lacks = [];
  if (Array.isArray(ents[APP_GROUPS]) && ents[APP_GROUPS].length
    && (missing.includes(APP_GROUPS) || info.profileGroups?.length === 0)) lacks.push("App Groups");
  if (ents[COMMUNICATION] === true && missing.includes(COMMUNICATION)) lacks.push("Communication Notifications");
  if (!lacks.length) return null;
  return { id: "no-notify", guide: true,
    text: `Your profile has no ${lacks.join(" or ")}, which ${String(name ?? "").trim() || "the app"} asks for: its notifications may not show. Import a newer profile that has ${lacks.length > 1 ? "them" : "it"}.` };
}

// The original app, under the same ID, is on the phone. `ours`: iFizBox signed that copy (a signed-apps record), so
// this is an update and nothing to warn about. R25: iOS refuses to put a signed app over an App Store one.
export function originalNote(name, { installed = false, ours = false } = {}) {
  if (!installed || ours) return null;
  return { id: "original", guide: false,
    text: `${appName(name)} is already on this iPhone under its own ID, and this replaces it. iOS won't put a signed app over the App Store copy: delete that one first (its data goes with it).` };
}

// F334: the team and App ID (the entitlements' ID) the website last signed each app with, by its Info.plist ID, in
// this browser's localStorage. iOS refuses an update whose application-identifier (TEAM.<App ID>) differs from the
// installed copy's, and deleting the app to get past that loses its data: so the website warns before signing it.
//   siteSigned(storage, bundleId)                      { team, appId } or null
//   rememberSiteSigned(storage, bundleId, { team, appId })
//   resignNote(before, { team, appId }, name)          the warning when team or App ID changed, else null
//   installWarningText(warnings)                       the sign job's warnings (websign-job.js result.warnings) as one message
export const SITE_SIGNED_KEY = KEYS.siteSigned;

const siteSignedAll = (storage) => {
  try {
    const all = JSON.parse(storage?.getItem?.(SITE_SIGNED_KEY) ?? "null");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch { return {}; }
};

export function siteSigned(storage, bundleId) {
  const r = bundleId ? siteSignedAll(storage)[bundleId] : null;
  return r && typeof r === "object" && (r.team || r.appId) ? { team: r.team ?? null, appId: r.appId ?? null } : null;
}

export function rememberSiteSigned(storage, bundleId, { team = null, appId = null } = {}) {
  if (!bundleId || (!team && !appId)) return;
  const all = siteSignedAll(storage);
  all[bundleId] = { team, appId };
  try { storage?.setItem?.(SITE_SIGNED_KEY, JSON.stringify(all)); } catch { /* full or blocked: no warning next time */ }
}

export const RESIGN_TITLE = "Signed Before Under Another ID";
export const RESIGN_BUTTONS = ["Cancel", "Sign Anyway"];

export function resignNote(before, { team = null, appId = null } = {}, name = "") {
  if (!before) return null;
  const teamChanged = Boolean(before.team && team && before.team !== team);
  const idChanged = Boolean(before.appId && appId && before.appId !== appId);
  if (!teamChanged && !idChanged) return null;
  const what = teamChanged && idChanged ? `another team (${before.team}) and App ID (${before.appId})`
    : teamChanged ? `another team (${before.team})` : `another App ID (${before.appId})`;
  const who = appName(name);
  return `${who} was signed here before under ${what}. If that copy is still on your iPhone, iOS won't update it with this one, and deleting it first loses its data.`;
}

export const INSTALL_WARNING_TITLE = "Before You Install";
export const INSTALL_WARNING_BUTTONS = ["Cancel", "Install"];
export const installWarningText = (warnings) => (Array.isArray(warnings) ? warnings : [])
  .map((w) => String(w ?? "").trim()).filter(Boolean).join("\n\n");

// F508: iFizBox re-signing itself with an explicit profile (not a wildcard) while the ID is kept: its signature's App ID
// then differs from its bundle ID, and iOS gives it no access to an .ipa opened from Files (OpenRescue.swift).
export function selfOpenNote(info, { keep = true } = {}) {
  const f = profileFacts(info);
  if (!keep || !f || f.wildcard || !f.appId || info?.app?.bundleId !== IFIZBOX_ID) return null;
  return { id: "self-open", guide: false,
    text: `An IPA you open from Files will ask to be chosen again, because this signature's App ID differs from ${NAME}'s bundle ID.` };
}

// B662b: an app whose executable signing.inspect found the App ID check's marker in (app.checksAppId: Facet and other
// apps on the same Wallet-folder helper) runs only when its signature's App ID is its own. Kept with a profile for
// another App ID, it says it's "signed for another app". A wildcard profile, or one for its own ID, gives it its own.
//   checksOwnId(info)            the app has the marker
//   refusesKept(info)            it has, and this profile (not a free Apple ID's) would sign it kept for another App ID
//   keepDefault(info, keep)      Custom Install's switch to start with: off for such an app, else `keep`
export const checksOwnId = (info) => info?.app?.checksAppId === true;

export function refusesKept(info) {
  const f = profileFacts(info), own = info?.app?.bundleId || "";
  if (!checksOwnId(info) || !f || !own || info?.pinned === true) return false;
  return !f.wildcard && Boolean(f.appId) && f.appId !== own;
}

export const keepDefault = (info, keep = true) => (keep && refusesKept(info) ? false : keep);

const checksIdText = (who, appId, keep) => keep
  ? `${who} runs only when it's signed for its own ID, which your profile's App ID (${appId}) isn't: turn Keep Bundle ID off or use a wildcard profile.`
  : `${who} runs only when it's signed for its own ID, which your profile's App ID (${appId}) isn't, so Keep Bundle ID is off for it.`;

// F613: plain Install, where the shell started Keep Bundle ID off itself (install's answer: keptOff = the profile's App
// ID): the same one line as Custom Install's, naming the app. Null when it didn't.
export const keptOffLine = (result, name = "") => (typeof result?.keptOff === "string" && result.keptOff
  ? checksIdText(appName(name || result.name), result.keptOff, false) : null);

// Custom Install's Keep Bundle ID group (signing-sheet.js) for a signing.inspect answer: { notes, guide } with the
// original-app note while the ID is kept (the old way installs a copy beside it, replacing nothing).
export function sheetNotes(info, { keep = true, installed = false, ours = false, name = "" } = {}) {
  const who = name || info?.app?.name || "";
  let notes = profileNotes(info, { keep, name: who, as: info?.appIdAs || "", bundleId: info?.app?.bundleId || "" });
  if (refusesKept(info)) { // B662b: said plainly first, in place of B662a's "if it says" note
    notes = notes.filter((n) => n.id !== "other-id");
    notes.unshift({ id: "checks-id", guide: false, text: checksIdText(appName(who), profileFacts(info).appId, keep) });
  }
  const notify = notifyNote(info, { keep, name: who });
  if (notify) notes.unshift(notify);
  const orig = keep ? originalNote(who, { installed, ours }) : null;
  if (orig) notes.unshift(orig);
  const self = selfOpenNote(info, { keep });
  if (self) notes.push(self);
  return { notes, guide: notes.some((n) => n.guide) };
}

// Whether the original (the app's own ID) is on the phone, and whether iFizBox signed that copy: apps.isInstalled
// {bundleIds} and signing.installed's records. Unknown counts as not installed.
export async function originalState(native, bundleId) {
  if (!bundleId || typeof native?.call !== "function") return { installed: false, ours: false };
  let installed = false, ours = false;
  try { installed = Boolean((await native.call("apps.isInstalled", { bundleIds: [bundleId] }))?.installed?.[bundleId]); } catch { /* unknown */ }
  if (installed) {
    try { ours = ((await native.call("signing.installed", {}))?.apps ?? []).some((a) => a?.bundleId === bundleId); } catch { /* unknown */ }
  }
  return { installed, ours };
}

// The IDs and the notes for one app: Info.plist's ID, the entitlements' ID (the profile's App ID, a wildcard
// narrowed), and what to say. Throws as targetBundleId does for a profile without an App ID.
export function keepPlan(profile, bundleId, { keep = true, name = "" } = {}) {
  const f = profileFacts(profile) ?? { appId: "*" };
  const entitlementsId = targetBundleId(f.appId || "*", bundleId);
  const id = keep ? bundleId : entitlementsId;
  return { keep, bundleId: id, entitlementsId, notes: profileNotes(profile, { keep, name, as: entitlementsId, bundleId }) };
}
