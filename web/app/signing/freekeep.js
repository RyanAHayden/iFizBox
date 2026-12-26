// F614: the free Apple ID's sign-in, kept in the iPhone's Keychain (native/Sources/FreeSession.swift) so the sideload
// app comes back signed in: the developer portal's token, its adsid, the team and the token's expiry. Never the
// password, and never localStorage. The website and the jailbreak app keep nothing (no bridge, or it refuses).
//
//   await saveSession(native, { token, adsid, team, expiry, duration }, now)   true once kept
//   await loadSession(native, now)    { token, adsid, team, until } or null; an expired or broken one is dropped
//   await dropSession(native)
//   restoreAtLaunch(native)           app.js: a kept sign-in back into the Free Apple ID page's memory
//   await restored()                  once that's done (signing/freeappid.js, before it asks for a sign-in)

let restoring = null;
export function restoreAtLaunch(native, page = () => import("../screens/free-apple-id.js")) {
  restoring = (async () => {
    if (await loadSession(native)) await (await page()).restoreFreeSession({ native }); // the page loads only with one
  })().catch(() => {});
  return restoring;
}
export const restored = () => restoring;

// Apple's expiry as ms: it may count seconds or ms. Without one, its duration (seconds) from now; with neither, null:
// kept until Apple ends the session.
export function sessionUntil({ expiry = null, duration = null } = {}, now = Date.now()) {
  const n = Number(expiry);
  if (n > 0) return n < 1e12 ? n * 1000 : n;
  const d = Number(duration);
  return d > 0 ? now + d * 1000 : null;
}

export async function dropSession(native) {
  if (!native?.call) return;
  try { await native.call("freeid.dropSession", {}); } catch { /* an app without it keeps none */ }
}

export async function saveSession(native, { token, adsid, team, expiry = null, duration = null } = {}, now = Date.now()) {
  if (!native?.call || !token || !adsid || !team?.teamId) return false;
  const value = JSON.stringify({ token, adsid, team: { teamId: team.teamId, name: team.name ?? null },
    until: sessionUntil({ expiry, duration }, now) });
  try { await native.call("freeid.keepSession", { value }); return true; } catch { return false; }
}

export async function loadSession(native, now = Date.now()) {
  if (!native?.call) return null;
  let kept;
  try { kept = await native.call("freeid.session", {}); } catch { return null; }
  if (typeof kept !== "string") return null;
  let s = null;
  try { s = JSON.parse(kept); } catch { /* dropped below */ }
  if (!s?.token || !s.adsid || !s.team?.teamId || (s.until != null && !(Number(s.until) > now))) {
    await dropSession(native);
    return null;
  }
  return s;
}
