// ---- B789b: Apple asked about the certificate without a tap (signing.checkCertificate), sideload build -------------
//
//   await askRevocation(identity)     the certificate's revocation { status, revokedAt?, checked } or null (not known:
//                                     offline). Asks at most once a day per certificate: an answer the shell kept
//                                     (identity.revocation.checked) counts across launches; a failed ask doesn't count.
//                                     Revoked is for good: never asked again.
//   await askOnOpen(identity, { onRevoked })   Installation & Signing opening: onRevoked() when the ask found it revoked
//   await stopIfRevoked()             before an install: true when it must not go on (an alert said why and what to
//                                     do). Good, unknown, offline, no certificate or a slow Apple never block.
//
// Each takes `native` (the bridge) so tests can pass a fake.
// SPDX-License-Identifier: GPL-3.0-or-later
import { bridge } from "./common.js";
import { freeProfile } from "../core/signing.js";
import { certificateRevoked } from "../core/installroute.js";
import { format, settingsRoute } from "../router.js";
import { showAlert } from "../nav/alert.js";

export const ASK_EVERY = 24 * 60 * 60 * 1000;
// How long an install waits for Apple's answer; the ask goes on after it, and the shell keeps what comes.
export const PATIENCE = 5000;

const asked = new Map(); // certificate -> { at, answer } asked in this run of the app
const key = (id) => String(id?.serial || `${id?.name ?? ""}|${id?.expires ?? ""}`);
const recent = (at, now) => Math.abs(now - at) < ASK_EVERY; // a clock set back doesn't hold it for ever

export async function askRevocation(identity, { native, now = Date.now() } = {}) {
  if (!identity) return null;
  const known = identity.revocation ?? null;
  if (certificateRevoked(identity) || (known?.checked && recent(Date.parse(known.checked), now))) return known;
  const k = key(identity);
  let entry = asked.get(k);
  if (!entry || !recent(entry.at, now)) {
    const answer = (async () => bridge(native).call("signing.checkCertificate", {}))()
      .then((r) => r ?? null, () => { asked.delete(k); return null; });
    entry = { at: now, answer };
    asked.set(k, entry);
  }
  return (await entry.answer) ?? known;
}

export async function askOnOpen(identity, { native, onRevoked = () => {} } = {}) {
  if (!identity || certificateRevoked(identity)) return;
  const revocation = await askRevocation(identity, { native });
  if (certificateRevoked({ revocation })) onRevoked();
}

// The certificate is the Free Apple ID's (settings.js freeInUse).
async function fromFreeAppleID(identity) {
  if (freeProfile({ identity })) return true;
  try { return (await import("../screens/settings.js")).freeInUse(identity); } catch { return false; }
}

// Not openRoute (signing/device.js): that comes back to this page once signing is "ready", which a revoked
// certificate already counts as.
const open = (path) => { location.hash = format(settingsRoute(path)).replace(/^#/, ""); };

const day = (iso) => { const d = new Date(iso ?? ""); return Number.isNaN(d.getTime()) ? "" : ` on ${d.toLocaleDateString()}`; };

// `status`: a signing.status answer the caller already has.
export async function stopIfRevoked({ native, status = null, alert = showAlert, go = open, patience = PATIENCE } = {}) {
  let identity, revocation;
  try {
    status ??= await bridge(native).call("signing.status", {});
    if (typeof status === "string") status = JSON.parse(status);
    identity = status?.identity;
    if (!identity) return false;
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(resolve, patience, null); });
    revocation = await Promise.race([askRevocation(identity, { native }), late]);
    clearTimeout(timer);
  } catch {
    return false;
  }
  if (!certificateRevoked({ revocation })) return false;
  const free = await fromFreeAppleID(identity);
  // Home's signing tile and the Signing pages read the status again
  if (typeof CustomEvent === "function") globalThis.dispatchEvent?.(new CustomEvent("ifizbox:signing-status", { detail: { ...identity, revocation } }));
  const why = `Apple revoked ${free ? "your Free Apple ID's certificate" : "your certificate"}${day(revocation.revokedAt)}, so apps signed with it won't open.`;
  const what = free ? "Make a new one: on Free Apple ID, tap Refresh Profile or Sign In Again."
    : "Replace it with a new certificate and its profile.";
  const { index } = await alert({ title: "Certificate Revoked", message: `${why} ${what}`,
    buttons: ["Cancel", free ? "Free Apple ID" : "Replace Certificate"], cancel: 0 }) || {};
  if (index === 1) go(["signing", free ? "free-id" : "certificate"]);
  return true;
}
