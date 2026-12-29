// ---- Settings > Installation's route (core/installroute.js) -----------------------------------------------------
// The bridge params one install adds for the chosen route: { route: "idevice" } (This iPhone: paired, with the
// built-in VPN), {} (the Signing Server), or null when the install was cancelled. When This iPhone can't be used, an
// alert says the install goes through the server. A run of installs (the IPA queue, Re-sign All) asks once: the answer
// holds for ROUTE_HOLD ms.
export const ROUTE_HOLD = 60_000;
let heldRoute = null;
export async function chooseRoute({ native, alert = showAlert, storage = storageOf(), now = Date.now } = {}) {
  const choice = storedRoute(storage);
  if (choice !== "iphone") return {};
  if (heldRoute && now() - heldRoute.at < ROUTE_HOLD) return heldRoute.params;
  let status = null;
  try { status = await bridge(native).call("idevice.status", {}); } catch { status = null; }
  const d = decideRoute(choice, status, onCellularChoice(storage)); // F417
  if (d.alert) {
    const a = ROUTE_ALERTS[d.alert];
    await alert({ title: a.title, message: a.message, buttons: a.buttons, cancel: 0 });
  }
  const params = routeParams(d);
  if (!d.cellular) heldRoute = { at: now(), params }; // F417: cellular is read again for the next run
  return params;
}
export const forgetRoute = () => { heldRoute = null; };

// B316: a This iPhone install that failed to reach the phone, worded by core routeFailureOf with idevice.status read
// now and remembered, so Installation & Signing and Home show the broken state until a check passes. Other failures keep deviceError's words.
export async function routeWords(err, why, native) {
  let st = null;
  try { st = await bridge(native).call("idevice.status", {}); } catch { st = null; }
  const f = routeFailureOf(err, st);
  if (!f) return why;
  rememberRouteFailure(f);
  return { ...why, title: f.title, message: f.message, fix: f.fix, button: f.button };
}
// A failure's Fix (its alert, the run's Log): Pairing, or Installation & Signing, which checks the connection at once
// (F409; a page already on screen isn't drawn again, so it is told).
// Not openRoute: it remembers the page it left, and Installation & Signing goes back there once signing is ready.
const openFix = (path) => { location.hash = format(settingsRoute(path)).replace(/^#/, ""); };
export function runFix(fix, { go = openRoute, later = setTimeout } = {}) {
  if (go === openRoute) go = openFix;
  if (fix === "pair") return go(["installation", "pair"]);
  if (fix === "check") {
    askFix();
    go(["installation"]);
    later(tellFix, 600);
  }
  return undefined;
}
import { format, settingsRoute } from "../router.js";
import { showBanner } from "../nav/banner.js";
import { phaseLabel, deviceError, rateText, isLiveContainer } from "../core/signing.js"; // rateText: B262
import { IFIZBOX_ID } from "../core/websign.js";
import { withKeep, keptOffLine } from "../core/keepid.js";
import { progressHUD, RESTART_BY_HAND, RETURN_LABEL, lockSelfUpdate, WAITING_LABEL } from "../nav/progress.js";
import { recordSelfUpdate } from "../core/selfupdate.js";
import { showAlert } from "../nav/alert.js";
import { NAME } from "../brand.js";
import { storedRoute, decideRoute, ALERTS as ROUTE_ALERTS, routeParams } from "../core/installroute.js";
import { routeFailureOf, rememberRouteFailure, clearRouteFailure, askFix, tellFix } from "../core/installroute.js"; // B316
import { SELF_RESTART } from "../core/apprun.js";
import { KNOWN_MALWARE, askInsecure, bridge, failed, keepIpaHash, refusing, stopNative, storageOf,
  untilCancel } from "./common.js";
import { getServer, defaultServer } from "./identity.js";
import { serverFallback, USE_SERVER, USE_SERVER_LINE } from "../core/installroute.js"; // F366
import { isSelfIpa, finishHere, hereLabel, shownName } from "./common.js";
import { lastDevice, openRoute } from "./device.js";
import { onCellularChoice } from "../core/cellular.js"; // F417
import { cellularAsk, cellularStopped } from "./cellular.js";
import { followHereSelf, followSelfUpdate } from "./selfupdate.js";

// Signs `url` (an IPA) on the phone and opens the install link: true once iOS was asked to install; false after an
// error, which an alert explains (no_server and no_identity then open Settings > Signing).
// F68: `params` replaces { url } with the look-first sheet's { token, name?, bundleId?, icon?, removeExtensions? }
// (core/signing.js installParams); `after(result, h)` runs with the HUD still up once iOS has the link (the sheet
// follows iOS's own progress there) and hides it itself.
let installing = false; // one install at a time: a second tap (or a doubled handler) while one runs is dropped
export const installingNow = () => installing; // F410b
export async function installOnDevice(opts, deps) {
  if (installing) return false;
  installing = true;
  // B252: the app keeps running in the background from Confirm on (the route check, then the signing), not only
  // once the IPA downloads or copies; signing.install holds it too while it runs, so this ends with the call
  const keep = deps?.keep ?? holdApp;
  keep(deps?.native, true);
  try {
    // B800: LiveContainer under a profile it can't run on: asked before anything downloads
    if ([opts.bundleId, opts.params?.bundleId].some(isLiveContainer)) {
      const lc = await import("./livecontainer.js");
      if (!(await lc.confirmLiveContainer({ keep: opts.params?.keepBundleId ?? undefined, native: deps?.native, alert: deps?.alert }))) return false;
    }
    return await installOnDeviceOnce(opts, deps);
  } finally { installing = false; keep(deps?.native, false); }
}

// B252: signing.hold {on} (Sideload.hold): KeepAlive for the page's install, from Confirm until it ends. Not waited
// for; an older shell without the call refuses it and the install goes on as before.
export function holdApp(native, on) {
  try { Promise.resolve(bridge(native).call("signing.hold", { on })).catch(() => {}); } catch { /* no bridge */ }
}

// F366: the failed install again through the default Signing Server, once (the alert's button or the log's line).
// `inline`: from inside the failed install (its alert), which still holds installOnDevice's one-at-a-time.
function serverRetry(opts, deps) {
  let used = false;
  return {
    run({ inline = false } = {}) {
      if (used) return Promise.resolve(false);
      used = true;
      const o = { ...opts, server: true };
      return inline ? installOnDeviceOnce(o, deps) : installOnDevice(o, deps);
    },
  };
}

// F400: `listed` ({ version, size }, core/appqueue.js listedOf): what the source lists for `url`; the shell uses an IPA
// it kept from a failed install of that url only when it still matches
// B502a1a: `bundleId`: the app's own ID when `params` holds a look's token (a free Apple ID's App ID is named after it)
async function installOnDeviceOnce({ url, name = "", onInstalled = () => {}, params = null, after = null, host = false, server = false, listed = null, bundleId = null, resign = false },
  { native, hud = progressHUD, alert = showAlert, go = openRoute, later = setTimeout, follow = null, session = null, openGroup = null, signIn = undefined } = {}) {
  forgetRoute();
  // F366: `server`: this install goes through the default Signing Server whatever Install Apps With says
  const route = server ? {} : await chooseRoute({ native, alert });
  if (!route) return false;
  const manifestServer = server && server !== "own" ? defaultServer() : getServer(); // F417: "own": the user's
  // This iPhone: installd puts the app (iFizBox too) in place itself, so no Signing Server and no hosting.
  const self = isSelfIpa(url) || host; // iFizBox itself, whichever route
  // B475: on a free Apple ID's profile iFizBox's own update takes the profile's <bundle ID>.<TEAMID> (the shell
  // refuses the Signing Server route itself then: free_profile, worded by deviceError)
  if (self) {
    const fp = await import("./freeprofile.js");
    if (await fp.onFreeProfile(native)) params = fp.selfParams(params ?? { url });
  }
  const hosted = host; // F417: for the Signing Server instead
  if (route.route) host = false;
  // B735: a free Apple ID with no sign-in: asked for now, before anything downloads; Cancel installs nothing
  if (route.route && !self && !resign) {
    const free = await import("./freeappid.js");
    if (!(await free.signInFirst(bridge(native), { bundleId: params?.bundleId || bundleId, original: bundleId, alert,
      session: session ?? free.liveSession, signIn }))) return false;
  }
  const h = hud("Downloading");
  h.onCancel?.(() => stopNative(native));
  let lastHere = null;
  let rate = 0; // B262
  let result;
  const wait = cellularAsk({ alert }).watch(() => stopNative(native)); // F417
  h.onCancel?.(() => wait.end());
  let own = null; // B502a1a
  try {
    const onEvent = (ev) => {
      if (ev?.log) h.page?.raw?.(ev.log); // the shell's console lines (Sideload.swift install's log)
      // B111: This iPhone: the copy's and installd's own percents ({here}), not the overall "Installing on this iPhone"
      const here = route.route ? hereLabel(ev) : null;
      if (route.route) wait.phase(ev?.here); // F417
      if (here) {
        if (ev.here !== lastHere) {
          lastHere = ev.here;
          if (ev.here === "installing" && self) h.page?.step?.(SELF_RESTART);
        }
        h.set(here.label);
        return;
      }
      if (route.route && lastHere && ["here", "airplane", "airplaneOff", "appWait", "networkWait"].includes(ev?.phase)) return; // a newer shell sends both: {here} wins
      const t = phaseLabel(ev);
      // B262: the download's last MB/s (the shell's once-a-second {rate}) stays on the label between its ticks
      if (ev?.phase === "downloading" && ev.rate != null) rate = Number(ev.rate) || 0;
      if (t) h.set(ev?.phase === "downloading" && rate > 0 ? `${t}, ${rateText(rate)}` : t);
    };
    let sending = params ?? { url };
    // B502a1a: only This iPhone installs a free profile's app (the shell answers free_profile on the server route)
    if (route.route) {
      own = await untilCancel(h, ownAppId({ native, params: sending, listed, name, bundleId, resign, self, h, alert, openGroup, session, signIn, onEvent }));
      sending = own.params;
    }
    // manifestServer: the signing server hands iOS the manifest while iFizBox serves the IPA over plain HTTP at
    // 127.0.0.1 (nothing to set up on the phone; the server sees only the app's ID, version and name).
    const send = () => {
      // B502a1a: Cancel tapped while the App ID was being made: nothing is installed
      if (h.cancelled) return Promise.reject(Object.assign(new Error("Cancelled"), { code: "cancelled" }));
      return untilCancel(h, askInsecure((extra) => bridge(native).call("signing.install", { ...withKeep(sending), ...(listed ? { listed } : {}), manifestServer, ...refusing(), ...(host ? { host: true } : {}), ...route, ...extra }, onEvent),
        { alert, url: sending.url ?? null })); // B469: params with a url (Lite's own update with {ownIcon})
    };
    result = await (own ? untilCancel(h, own.install(send)) : send());
  } catch (e) {
    const stopped = wait.end();
    if (h.cancelled) return false;
    if (stopped && e?.code === "cancelled") { // F417: the popup's answer
      if (stopped === "server") {
        h.hide();
        return installOnDeviceOnce({ url, name, onInstalled, params, after, host: hosted, server: "own", listed }, { native, hud, alert, go, later, follow });
      }
      const why = cellularStopped(stopped).message;
      failed(h, `${why.charAt(0).toUpperCase()}${why.slice(1)}.`);
      return false;
    }
    if (e?.code === "cancelled") { h.hide(); return false; } // B104: Cancel on This Download Is Not Secure
    if (own?.asked(e)) { failed(h, `${e.message}.`); return false; } // B502a1a: the Sign In Needed prompt is up
    let why = deviceError(e, name);
    if (route.route) why = await routeWords(e, why, native); // B316: the route's own words; kept until a check passes
    failed(h, why.message);
    const guide = await import("../core/devguide.js"); // F633: not at startup (module-graph.test.js)
    const fix = why.fix && why.button ? why : await guide.devModeFix(e, native); // Developer Mode off: Open Settings
    // F366: This iPhone couldn't be reached: the Signing Server for this install, besides the fix (alert and log)
    const fallback = serverFallback(e, route) ? serverRetry({ url, name, onInstalled, params, after, host, ...(listed ? { listed } : {}) }, { native, hud, alert, go, later, follow }) : null;
    if (fallback) h.page?.help?.(USE_SERVER_LINE, { label: USE_SERVER, action: () => { fallback.run(); } });
    const buttons = [...(fix ? ["OK", fix.button] : ["OK"]), ...(fallback ? [USE_SERVER] : [])];
    const { index } = await alert({ title: e?.code === "malware" ? KNOWN_MALWARE : why.title, message: why.message, buttons, ...(buttons.length > 1 ? { cancel: 0 } : {}) }) || {};
    if (why.open === "signing") go(["signing"]);
    if (fix && index === 1) await (fix.fix === guide.DEV_MODE_FIX ? guide.openGuide(native, guide.DEV_MODE_GUIDE) : runFix(fix.fix, { go }));
    if (fallback && index === buttons.length - 1) return fallback.run({ inline: true });
    return false;
  }
  wait.end();
  if (route.route) clearRouteFailure(); // B316: an install went through: the route works
  keepIpaHash(storageOf(), result, { bundleId: params?.bundleId ?? null }); // F292
  if (h.cancelled) return false;
  if (route.route && !self && result?.bundleId !== IFIZBOX_ID) {
    // B111: This iPhone answers once installd has the app: no iOS prompt to follow, so Installed and Open <app>
    onInstalled(result);
    finishHere(h, result, { native, name, later });
    return true;
  }
  if (route.route) {
    // B123: This iPhone, iFizBox itself: installd ends iFizBox while it installs over it, so an answer means it
    // didn't. The new version is in place: say to close it by hand (no locked "Closing" that never closes)
    onInstalled(result);
    if (typeof h.finish === "function") {
      // B159: unless the shell answered because installd stood waiting for it, and is closing itself now
      if (await followHereSelf(h, { native, later })) return true;
      h.page?.step?.(RESTART_BY_HAND);
      h.finish({ label: RETURN_LABEL, status: "Installed" });
    } else later(() => (h.done ? h.done("Done") : h.hide()), 1200);
    return true;
  }
  h.set(WAITING_LABEL); // B424: iOS has the install link, nothing more
  onInstalled(result);
  { const line = keptOffLine(result, shownName(name, result)); if (line) h.page?.help?.(line, { label: "" }); } // F613
  // iFizBox itself (host): iOS's Install prompt is up, and iFizBox closes once it's answered so the install finishes
  // (native CloseForUpdate): say so first (user 2026-11-18).
  if (host) showBanner({ title: NAME, message: `Press Install and keep ${NAME} open: it closes by itself once iOS starts downloading the new version. Open it again once the new icon appears.`, wait: true });
  if (after) { after(result, h); return true; }
  // F169: a plain Install ends through followInstall (signing-sheet.js): Done once iOS has the link (user 2026-11-18).
  // Not for iFizBox itself (host, or its own IPA or ID): iOS closes iFizBox while it installs over it.
  if (result?.bundleId && !host && !isSelfIpa(url) && result.bundleId !== IFIZBOX_ID) {
    const followInstall = follow ?? (await import("../signing-sheet.js")).followInstall;
    // B150: the caller's name (the source's, as the app was picked) before the IPA's own
    followInstall(bridge(native), result.bundleId, h, { later, name: shownName(name, result), device: result.device ?? lastDevice });
    return true;
  }
  // B49: iFizBox itself: the page ends locked on "Closing iFizBox" (no Close to tap) until iOS closes the app.
  // B83: the shell closes it only once iOS has the whole IPA; the page follows that, and offers Try Again if iOS
  // never took it. The version is kept so the next launch can tell it didn't land.
  if (host || isSelfIpa(url) || result?.bundleId === IFIZBOX_ID) {
    if (host) recordSelfUpdate(storageOf(), result?.version);
    // B123: hosted, "Waiting for iOS" until the shell says it is closing
    lockSelfUpdate(h, { later, ...(host ? { label: WAITING_LABEL } : {}) });
    if (host) followSelfUpdate(h, { native, waiting: true, later, retry: () => installOnDevice({ url, name, onInstalled, params, after, host, ...(listed ? { listed } : {}) }, { native, hud, alert, go, later, follow }) });
    return true;
  }
  // iOS asks "Install …?" over the app: the progress page ends on Done (signed and handed to iOS), Return under it.
  later(() => (h.done ? h.done("Done") : h.hide()), 1200);
  return true;
}

// ---- B502a1a: a free Apple ID: the app's own App ID before signing.install ---------------------------------------
// As the app queue's signing.prepare (signing/freeappid.js withOwnAppId): the App ID <bundle id>.<TEAMID> is made or
// reused and its profile handed in before the shell signs; app_id_taken shows the Sign In Needed prompt. The App ID is
// named after the IPA's own bundle ID, which signing.install only answers once it is installed, so with Apple's session
// an IPA not looked at yet is looked at first (signing.inspect) and installed by that look's token.
//   -> { params (signing.install's), install(send), asked(error): the prompt is already up for it }
async function ownAppId({ native, params, listed, name, bundleId, resign, self, h, alert, openGroup, session, signIn, onEvent }) {
  const free = await import("./freeappid.js");
  const n = bridge(native);
  const live = session ?? free.liveSession;
  let sending = params;
  const job = { id: self ? IFIZBOX_ID : bundleId, name, ...(resign ? { mode: "resign" } : {}) };
  // F463c: what signing.inspect needs of the install's edits to name the extensions' App IDs
  const choices = Object.fromEntries(["bundleId", "removeExtensions"].filter((k) => params[k]).map((k) => [k, params[k]]));
  if (!self && !params.token && params.url) {
    const s = await live();
    const held = s ? await free.pinnedProfile(n) : null;
    if (held && s.teamId === held.team) {
      const { url, ...edits } = params;
      try {
        const info = await askInsecure((extra) => n.call("signing.inspect",
          { ...withKeep({ url }), ...choices, ...(listed ? { listed } : {}), ...extra }, onEvent), { alert, url });
        sending = { ...edits, token: info.token };
        job.id = info.app?.bundleId;
        job.name = name || info.app?.name;
        job.extensions = free.inspected(info.extensionAppIds);
      } catch (e) {
        if (!/unknown method/i.test(String(e?.message ?? e))) throw e; // an older shell: install as before
      }
    }
  } else if (!self && params.token && await live()) {
    // F463c: a Custom Install's look: its extensions' App IDs, with the choices made since (nothing downloads)
    try {
      job.extensions = free.inspected((await n.call("signing.inspect", { token: params.token, ...choices }))?.extensionAppIds);
    } catch { /* an older shell, or a look that ran out (signing.install says so) */ }
  }
  return {
    params: sending,
    asked: (e) => e?.message === free.SIGN_IN_ROW || e?.code === "sign_in_cancelled",
    // The answer is wrapped: withOwnAppId signs again when it names another bundle ID, and an install is done once.
    install: async (send) => (await free.withOwnAppId(job, sending, async () => ({ result: await send() }), {
      native: n, alert, session: live, signIn, log: (line) => h.page?.raw?.(line),
      // T89: the finished progress page covers the app (h.hide only completes it): closed, then the group's page.
      // A page another job still runs on stays: nothing would bring it back.
      go: () => (openGroup ?? free.openFreeGroup)({ runPage: () => h.page && { dismiss: () => (h.page.finished === false ? undefined : h.page.close?.()) } }),
    })).result,
  };
}
