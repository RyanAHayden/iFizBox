// F517: ifizbox://renew. When iFizBox runs as a guest of its host (LiveContainer), the link re-signs and reinstalls the
// host with a fresh profile, so a Shortcuts Personal Automation opening
// livecontainer://livecontainer-launch?bundle-name=<bundle ID>.app&open-url=<base64 of ifizbox://renew, aWZpemJveDovL3JlbmV3> renews it weekly.
// No alert. installd ends the host during the install, so the install call never returns: the app list is read
// again until the host's signature is newer. Skipped with a notice (the HUD, not an alert) when pairing or the route is missing.
//   await renewHost({ native, hud, wait, handProfiles, sign, limits }) -> "renewed" | "no-host" | "no-pairing" | "no-route" | "revoked" | "failed"
// SPDX-License-Identifier: GPL-3.0-or-later
import { liveHUD } from "./nav/hud.js";
import { NAME } from "./brand.js";
import { nativeBridge } from "./native.js";
import { routeReady } from "./core/installroute.js";
import { getServer } from "./signing/identity.js";
import { renewOutcome } from "./core/freeroute.js";
import { KEYS } from "./core/storagekeys.js";

// F520: the marker kept before the install (the process ends mid-install); checkRenewResult reads it on the next launch.
export const PENDING_KEY = KEYS.renewPending;
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export async function checkRenewResult({ native = nativeBridge(), hud = liveHUD, storage = store(), now = Date.now(), later = setTimeout } = {}) {
  let marker = null;
  try { marker = JSON.parse(storage?.getItem(PENDING_KEY) ?? "null"); } catch { marker = null; }
  if (!marker) return null;
  let host = null;
  try { host = hostRecord((await native.call("signing.installed", {}))?.apps); } catch { return null; }
  const r = renewOutcome(marker, host, now);
  if (!r || r.state === "pending") return r;
  storage.removeItem(PENDING_KEY);
  const h = hud(r.text); later(() => h.hide?.(), 5000);
  return r;
}

// The host's bundle ID: LiveContainer, with a free profile's team suffix (com.kdt.livecontainer.<TEAM>).
export const HOST_ID = /^com\.kdt\.livecontainer\b/i;
export const hostRecord = (apps) => (Array.isArray(apps) ? apps : []).find((a) => HOST_ID.test(String(a?.bundleId ?? ""))) ?? null;
export const RENEW_WAIT = { every: 3000, limit: 180_000 };
const stamp = (a) => Date.parse(a?.expires ?? "") || 0;

export const NOTICES = {
  "no-host": "Renew: LiveContainer isn't one of the apps signed here, so nothing was renewed.",
  "no-pairing": "Renew skipped: pair this iPhone in Settings first.",
  "no-route": "Renew skipped: finish setting up This iPhone in Installation & Signing first.",
  "no-session": `Renew needs your Free Apple ID signed in: sign in, then open the ${NAME} link again.`,
  "no-profile": "Renew skipped: no fresh Free Apple ID profile could be made for this team. Check the Free Apple ID in Installation & Signing.",
  failed: `Renew didn't finish: open ${NAME} again to check.`,
  revoked: "Renew skipped: Apple revoked your certificate. Get a new one in Installation & Signing.",
};

export async function renewHost({ native = nativeBridge(), hud = liveHUD, wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  handProfiles = null, openSignIn = null, sign = null, limits = RENEW_WAIT, notice = 3500, later = setTimeout } = {}) {
  const say = (kind) => { const h = hud(NOTICES[kind]); later(() => h.hide?.(), notice); return kind; };
  let st = null;
  try { st = await native.call("idevice.status", {}); } catch { st = null; }
  if (!st?.paired) return say("no-pairing");
  if (!routeReady(st)) return say("no-route");
  let before = null;
  try { before = hostRecord((await native.call("signing.installed", {}))?.apps); } catch { return say("failed"); }
  if (!before) return say("no-host");
  // B789b: a host signed again with a revoked certificate wouldn't open
  if (await (await import("./signing/revocation.js")).stopIfRevoked({ native, alert: async () => {} })) return say("revoked");
  const hand = handProfiles ?? (await import("./screens/signed-apps.js")).handFreeProfiles;
  // B665: no Free Apple ID session = no fresh profile handed in, and the shell would sign under the old one (the expiry stays)
  const handed = await hand(native);
  if (handed === false) {
    say("no-session");
    try { await (openSignIn ?? (async () => (await import("./signing/freeappid.js")).openFreeGroup()))(); } catch { /* the notice stands */ }
    return "no-session";
  }
  // B689: only true means a fresh profile went in (none pinned, another team, or a non-session error all stop too)
  if (handed !== true) return say("no-profile");
  try { store()?.setItem(PENDING_KEY, JSON.stringify({ bundleId: before.bundleId, before: before.expires ?? "", at: Date.now() })); } catch { /* no storage */ }
  const h = hud("Renewing");
  // started, never awaited to its end: the host (and this guest) goes down with the install
  let settled = null, done = false;
  const run = (sign ?? ((p) => native.call("signing.resign", p)))({ bundleId: before.bundleId, manifestServer: getServer(), route: "idevice" });
  Promise.resolve(run).then(() => { settled = "done"; }, () => { settled = "failed"; });
  try {
    for (let waited = 0; waited <= limits.limit; waited += limits.every) {
      await wait(limits.every);
      let now = null;
      try { now = hostRecord((await native.call("signing.installed", {}))?.apps); } catch { now = null; }
      if (now && stamp(now) > stamp(before)) { done = true; try { store()?.removeItem(PENDING_KEY); } catch { /* no storage */ } h.done?.("Renewed"); return "renewed"; }
      if (settled === "failed") break;
    }
  } finally { if (!done) h.hide(); }
  return say("failed");
}
