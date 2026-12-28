// ---- B502a1: a free Apple ID gives each app an App ID of its own ------------------------------------------------
// A free Apple ID's profile installs only the app whose bundle ID is its App ID, so before the app queue signs one, the
// App ID <bundle id>.<TEAMID> is made or reused (core/freeroute.js ensureAppId), its profile downloaded and handed to
// the shell (signing.addProfile; native/sign/FreeAppID.swift picks it when it signs). That needs Apple's session, which
// is the page's (screens/free-apple-id.js freeSession; kept in the Keychain between launches, ./freekeep.js). Without
// one, an app that needs an App ID of its own asks for the sign-in before anything is downloaded (B735, signInFirst; the sheet is signing/freesignin.js);
// the shell's app_id_taken refusal still shows a prompt. Loaded lazily (signing/queue.js prepareOnDevice).
//
//   await pinnedProfile(native)        { team, appId } when the shell signs with a free profile for one app, else null
//   await signInFirst(native, { bundleId, original, alert, session, signIn, waiting })
//                                      false when the sign-in was asked for and cancelled: install nothing
//   await addAppProfile({ native, portal, teamId, bundleId, name })   -> { identifier, made }
//   await withOwnAppId(job, params, sign, { native, discard, log, alert, session, go, signIn, waiting })
//                                      `sign` (signing.prepare) with the app's profile handed in first. `discard(token)`
//                                      frees a copy signed again because the IPA's bundle ID isn't the one listed, or
//                                      (F463c) an extension had no profile. `job.extensions`: signing.inspect's.
//   await addExtensionProfiles({ native, portal, teamId, extensions, name, log })   -> the identifiers handed in
import { ensureAppId, ensureExtensionAppIds, freeAppId, setupError } from "../core/freeroute.js";
import { downloadFreeProfile } from "../core/appgroup.js"; // B778
import { b64encode } from "../core/gsa.js";
import { canConnect, decideRoute, storedRoute } from "../core/installroute.js";
import { freeProfile } from "../core/signing.js";
import { signingPage } from "../core/signingpage.js";
import { format, settingsRoute } from "../router.js";

export const SIGN_IN_TITLE = "Sign In Needed";
// B735: before the download; then after a refusal. "sign in" fits the form's Sign In and Ready's Sign In Again.
export const SIGN_IN_ASK = "Your certificate is fine. Apple needs you to sign in with your free Apple ID to add a new app.";
export const SIGN_IN_MESSAGE = "Your certificate is fine, but Apple needs a sign-in to add a new app. Open Use a Free Apple ID, sign in, then install the app again.";
export const SIGN_IN_CANCELLED = "Sign-in cancelled, so nothing was installed";
export const BEAT_MS = 30_000; // how often `waiting` is told while the sign-in is up
export const SIGN_IN_ROW = "Sign in with your free Apple ID in Settings, then install it again";

const lower = (s) => String(s ?? "").toLowerCase();
const same = (a, b) => lower(a) === lower(b);
const known = (id) => (typeof id === "string" && id && !id.startsWith("library:") ? id : null);

export async function pinnedProfile(native) {
  try {
    let st = await native.call("signing.status", {});
    if (typeof st === "string") st = JSON.parse(st);
    const p = st?.identity?.profile;
    return p?.free && !p.wildcard && p.team && p.appId ? { team: p.team, appId: p.appId } : null;
  } catch { return null; }
}

export async function addAppProfile({ native, portal, teamId, bundleId, name = null }) {
  const identifier = freeAppId(bundleId, teamId);
  const { appIds } = await portal.listAppIds(teamId);
  const { appId, made } = await ensureAppId({ portal, teamId, appIds, identifier, name: name || "App" });
  const data = (await downloadFreeProfile({ portal, teamId, appId }))?.encodedProfile;
  if (!data) throw new Error("Apple sent no profile.");
  await native.call("signing.addProfile", { profile: b64encode(new Uint8Array(data)) });
  return { identifier, made };
}

// F463c: the extensions' App IDs (`extensions`: [{ identifier, name }], the shell's) made or reused, their profiles
// handed in. One that fails is logged and its extension left out; an ended session stops.
export async function addExtensionProfiles({ native, portal, teamId, extensions = [], name = null, log = () => {} }) {
  const given = [];
  if (!extensions.length) return given;
  const { appIds } = await portal.listAppIds(teamId);
  for (const x of await ensureExtensionAppIds({ portal, teamId, appIds, extensions, name: name || "App", log })) {
    try {
      const data = (await downloadFreeProfile({ portal, teamId, appId: x.appId, log }))?.encodedProfile;
      if (!data) throw new Error("Apple sent no profile.");
      await native.call("signing.addProfile", { profile: b64encode(new Uint8Array(data)) });
      log(`${x.made ? "Made" : "Using"} the App ID ${x.identifier}`);
      given.push(x.identifier);
    } catch (e) {
      if (e?.kind === "session") throw e;
      log(`No profile for ${x.identifier}: ${e?.message ?? e}`);
    }
  }
  return given;
}

// signing.inspect's extensionAppIds ([{ appId, name }]) as addExtensionProfiles takes them
export const inspected = (list) => (list ?? []).map((x) => ({ identifier: x.appId, name: x.name }));

// A recorded app's extensions' App IDs (signing.installed's extensionAppIds: "TEAM.identifier")
async function recorded(native, team, bundleId) {
  try {
    const apps = (await native.call("signing.installed", {}))?.apps ?? [];
    return (apps.find((a) => same(a.bundleId, bundleId))?.extensionAppIds ?? [])
      .filter((id) => String(id).startsWith(`${team}.`)).map((id) => ({ identifier: id.slice(team.length + 1) }));
  } catch { return []; }
}

export const liveSession = async () => {
  const m = await import("../screens/free-apple-id.js");
  await (await import("./freekeep.js")).restored(); // F614: the launch may still be reading the Keychain
  const s = m.freeSession();
  return s ? { ...s, end: m.endFreeSession } : null;
};

// B502a1c: the alert's Open. The run's page covers the app, so it goes first (closed once its run is over, put aside
// while it goes on); then the page holding the Free Apple ID group opens (Certificate, or Signing where Installation &
// Signing isn't one page) and slides to the group, which is drawn a moment after the page.
export const SHOW_TRIES = 20;
export async function openFreeGroup({ runPage, path, show, nav =globalThis.location, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  const page = (runPage ?? (await import("../screens/apprun.js")).runPage)();
  if (page?.busy) page.putAside(); else await page?.dismiss();
  const to = (path ?? (await import("../screens/settings.js")).freeIdPath)();
  nav.hash = format(settingsRoute(to)).replace(/^#/, "");
  const reveal = show ?? (await import("../screens/free-apple-id.js")).showFreeGroup;
  for (let i = 0; i < SHOW_TRIES; i += 1) {
    await wait(200);
    if (reveal()) return true;
  }
  return false;
}

// One prompt at a time, and never waited for: the run's other rows go on.
let asking = false;
function askSignIn(alert, go) {
  if (asking || !alert) return;
  asking = true;
  Promise.resolve(alert({ title: SIGN_IN_TITLE, message: SIGN_IN_MESSAGE, buttons: ["Cancel", "Open"], cancel: 0 }))
    .then((r) => { if (r?.index === 1) go(); }, () => {})
    .finally(() => { asking = false; });
}

// An app installed under the held profile's App ID stays there (FreeAppID.profile): no App ID is spent on it.
export async function staysOnHeld(native, held, original) {
  try {
    const apps = (await native.call("signing.installed", {}))?.apps ?? [];
    return apps.some((a) => same(a.bundleId, held.appId) && same(a.originalBundleId, original));
  } catch { return false; }
}

// B735: whether the app needs an App ID the phone has none of: not the held one's app, not installed under its own.
async function needsAppId(native, held, bundleId, original) {
  if (!bundleId) return true; // not known before the download (a plain URL): nearly every new app needs one
  const want = freeAppId(bundleId, held.team);
  if (same(want, held.appId) || await staysOnHeld(native, held, original ?? bundleId)) return false;
  try {
    const apps = (await native.call("signing.installed", {}))?.apps ?? [];
    // a record past its date: its profile has lapsed, so it needs a new one
    return !apps.some((a) => same(a.bundleId, want) && !(Date.parse(a.expires) <= Date.now()));
  } catch { return true; }
}

// Apple's session of the profile's team, still taken by Apple (asking for the App IDs spends nothing)
async function signedIn(session, team) {
  const s = await session();
  if (s?.teamId !== team) return false;
  try { await s.portal.listAppIds(team); } catch (e) {
    if (e?.kind === "session") { s.end?.(); return false; }
  }
  return true;
}

// B740: iOS refuses a free Apple ID's apps from the Signing Server, and the shell says so only at signing.open, after
// the queue's sign-in, download and signing. So an install that would go that way is refused before all three.
export const CHOOSE_THIS_IPHONE = () => "A free Apple ID's apps don't install from the Signing Server. "
  + `Choose This iPhone in ${signingPage()}, then install it again.`;
export const PAIR_THIS_IPHONE = () => "A free Apple ID's apps don't install from the Signing Server, and this iPhone "
  + `isn't paired yet. Pair it in ${signingPage()}, then install it again.`;

async function refuseSigningServer(native) {
  let st = null;
  try {
    st = await native.call("signing.status", {});
    if (typeof st === "string") st = JSON.parse(st);
  } catch { return; }
  if (!freeProfile(st)) return;
  const choice = storedRoute();
  let phone = null;
  try { phone = await native.call("idevice.status", {}); } catch { /* the shell can't say */ }
  // This iPhone chosen and not known to be unusable: the shell has the last word
  if (choice === "iphone" && (!phone || decideRoute(choice, phone).route === "idevice")) return;
  // no way in (no Network Extensions): core/signing.js deviceError's words say what works
  if (!canConnect(phone)) throw Object.assign(new Error("free_profile"), { code: "free_profile" });
  const words = choice === "iphone" && !phone.paired ? PAIR_THIS_IPHONE : CHOOSE_THIS_IPHONE;
  throw Object.assign(new Error(words()), { code: "free_server" });
}

const openSignInSheet = async () => (await import("./freesignin.js")).openSignIn();

// Installs that reach here while the prompt or the sheet is up share its answer.
let signing = null;
function askToSignIn(alert, signIn) {
  signing ??= (async () => {
    const r = await alert({ title: SIGN_IN_TITLE, message: SIGN_IN_ASK, buttons: ["Cancel", "Sign In"], cancel: 0 });
    return r?.index === 1 && Boolean(await signIn());
  })().finally(() => { signing = null; });
  return signing;
}

export async function signInFirst(native, { bundleId = null, original = null, alert = null, session = liveSession,
  signIn = openSignInSheet, waiting = () => {}, signal = null } = {}) {
  if (!alert || !native?.call) return true;
  const held = await pinnedProfile(native);
  if (!held || !(await needsAppId(native, held, known(bundleId), known(original))) || await signedIn(session, held.team)) return true;
  waiting(true); // B739: the run page says so from the start
  const beat = setInterval(() => waiting(true), BEAT_MS);
  // a stopped row leaves the wait; the others still have the prompt
  const stopped = new Promise((ok) => {
    if (signal?.aborted) ok(false);
    signal?.addEventListener?.("abort", () => ok(false), { once: true });
  });
  try {
    if (!(await Promise.race([askToSignIn(alert, signIn), stopped]))) return false;
  } finally { clearInterval(beat); }
  // signed in with another Apple ID whose certificate wasn't kept: the profile isn't that team's
  const now = await pinnedProfile(native);
  const ok = !now || (await session())?.teamId === now.team;
  if (ok) waiting(false); // B739: signed in, the install goes on
  return ok;
}

export async function withOwnAppId(job, params, sign, { native, discard = () => {}, log = () => {}, alert = null,
  session = liveSession, go = openFreeGroup, signIn, waiting, signal } = {}) {
  // A Re-sign keeps the installed app's ID, so it never asks.
  const install = !params?.record && job?.mode !== "resign";
  if (install && native?.call) await refuseSigningServer(native);
  if (install && !(await signInFirst(native, { bundleId: known(params?.bundleId) ?? job?.id,
    original: job?.id, alert, session, signIn, waiting, signal }))) {
    throw Object.assign(new Error(SIGN_IN_CANCELLED), { code: "sign_in_cancelled" });
  }
  // With no session nothing more is asked of the shell: only its refusal (a free profile's alone) matters.
  const held = native?.call && await session() ? await pinnedProfile(native) : null;
  let failure = null; // why no profile could be handed in: the reason of a refusal that follows
  const live = async () => {
    const s = await session();
    return s && s.teamId === held?.team ? s : null;
  };
  const give = async (bundleId, original) => {
    const s = await live();
    if (!s) return false;
    if (!same(freeAppId(bundleId, held.team), held.appId) && await staysOnHeld(native, held, original)) return false;
    try {
      const r = await addAppProfile({ native, portal: s.portal, teamId: held.team, bundleId, name: job?.name });
      log(`${r.made ? "Made" : "Using"} the App ID ${r.identifier}`);
      return true;
    } catch (e) {
      if (e?.kind === "session") s.end?.();
      else failure = e;
      log(`No App ID of its own: ${e?.message ?? e}`);
      return false;
    }
  };

  // F463c: its extensions' profiles, handed in; never a reason to fail the sign (the shell leaves out one without)
  const giveExtensions = async (list) => {
    const s = list.length ? await live() : null;
    if (!s) return 0;
    try {
      return (await addExtensionProfiles({ native, portal: s.portal, teamId: held.team, extensions: list, name: job?.name, log })).length;
    } catch (e) {
      if (e?.kind === "session") s.end?.();
      log(`No App IDs for its extensions: ${e?.message ?? e}`);
      return 0;
    }
  };

  const typed = known(params?.bundleId);
  const listed = typed || known(job?.id);
  // A Re-sign from the record keeps the installed bundle ID: only an app under an App ID of this team has one to renew.
  const resign = Boolean(params?.record);
  if (held && listed && (!resign || same(freeAppId(listed, held.team), listed))) await give(listed, known(job?.id) ?? listed);
  // F463c: the extensions signing.inspect named (job.extensions), or the record's; with no App ID for the app, none
  if (held && !failure) await giveExtensions(resign && listed ? await recorded(native, held.team, listed) : job?.extensions ?? []);

  let r;
  try {
    r = await sign();
  } catch (e) {
    if (e?.code !== "app_id_taken") throw e;
    if (failure) throw Object.assign(new Error(setupError(failure).message), { code: e.code });
    if (await live()) throw e;
    askSignIn(alert, go);
    throw Object.assign(new Error(SIGN_IN_ROW), { code: e.code });
  }
  // The IPA's own bundle ID isn't the one listed: its App ID, then signed again.
  const real = known(r?.originalBundleId);
  if (held && !typed && !resign && real) {
    const want = freeAppId(real, held.team);
    if (!same(want, freeAppId(listed ?? "", held.team)) && !same(r.bundleId, want) && await give(real, real)) {
      discard(r.token);
      r = await sign();
    }
  }
  // F463c: signing.prepare says which extensions it left out for want of a profile: their App IDs, then signed again
  const missing = (held && r?.missingExtensionAppIds) || [];
  if (await giveExtensions(missing.map((identifier) => ({ identifier })))) {
    discard(r.token);
    r = await sign();
  }
  return r;
}
