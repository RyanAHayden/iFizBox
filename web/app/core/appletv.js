// F612: the page's side of the appletv.* bridge (native/Sources/AppleTV.swift; Lite only). `native` is the backend's
// bridge: call(method, params, onEvent) -> Promise.

import { ensureAppId, freeAppId } from "./freeroute.js";
import { parseProfile } from "./signing.js";
import { b64encode } from "./gsa.js";

/**
 * F612a: the free Apple ID's tvOS profile (base64, for sign()) for one app on a paired TV: registers the TV in the
 * account as a tvOS device, makes or reuses the app's App ID and downloads its profile. `portal` is gsa.js DevPortal.
 * F621: an extension's own App ID is given as `identifier` (the shell's, never worked out here).
 */
export async function tvFreeProfile({ portal, teamId, tv, bundleId, identifier = freeAppId(bundleId, teamId), name = "App" }) {
  const same = (u) => String(u ?? "").toLowerCase() === String(tv.udid).toLowerCase();
  const tvos = { tvos: true };
  if (!(await portal.listDevices(teamId, tvos)).some((d) => same(d.deviceNumber))) {
    await portal.addDevice(teamId, tv.udid, tv.name || "Apple TV", tvos);
  }
  const { appIds } = await portal.listAppIds(teamId);
  const { appId } = await ensureAppId({ portal, teamId, appIds, identifier, name });
  const got = (await portal.downloadProfile(teamId, appId.appIdId, tvos))?.encodedProfile;
  if (!got) throw new Error("Apple sent no profile.");
  const data = new Uint8Array(got);
  if (!parseProfile(data).udids.some(same)) throw new Error("Apple's profile doesn't list this Apple TV yet. Try again in a minute.");
  return b64encode(data);
}

/**
 * F621: sign() for a free Apple ID, extensions (Top Shelf) kept: the app's tvOS profile, then, for the extensions the
 * shell says it left out, an App ID and profile each, and signed again. One Apple refuses is logged and left out; an
 * ended session stops. `tvs` is appleTv(native); `bundleId` the app's; the rest as sign() and tvFreeProfile().
 */
export async function tvFreeSign({ tvs, portal, teamId, tv, what, bundleId, name = "App", onStep, log = () => {} }) {
  const profile = await tvFreeProfile({ portal, teamId, tv, bundleId, name });
  const signed = await tvs.sign(tv.id, { ...what, profile }, onStep);
  const extensionProfiles = [];
  for (const identifier of signed.missingExtensionAppIds ?? []) {
    try {
      extensionProfiles.push(await tvFreeProfile({ portal, teamId, tv, identifier, name }));
    } catch (e) {
      if (e?.kind === "session") throw e;
      log(`No profile for ${identifier}: ${e?.message ?? e}`);
    }
  }
  return extensionProfiles.length ? tvs.sign(tv.id, { ...what, profile, extensionProfiles }, onStep) : signed;
}

/** The code an Apple TV shows, as typed: its 6 digits, else null (the app takes nothing else). */
export function tvCode(typed) {
  const s = String(typed ?? "").replace(/[ -]/g, "");
  return /^[0-9]{6}$/.test(s) ? s : null;
}

/**
 * B775: what to ask when a certificate's app can't get a tvOS profile, `state` as profile() answers it; null when it
 * can. The buttons: add (or change) the key; import what was bought (F634: an Apple TV certificate, B829d: with no key,
 * named for the tvOS profile that is all most need); Cancel.
 */
export function tvProfileAlert(state, tvName) {
  const wrap = (title, message, first, second = "Import Certificate") => ({ title, message, buttons: [first, second, "Cancel"], cancel: 2 });
  if (state === "no_key") {
    return wrap("Apple TV Needs a Profile", `Your iPhone's profile can't list an Apple TV. You can import a separate tvOS profile that lists ${tvName}, `
      + "or add an App Store Connect API key from your certificate's account to make one.", "Add Key", "Import tvOS Profile");
  }
  if (state === "wrong_team") {
    return wrap("Key Is From Another Account", "Your certificate is fine, but your App Store Connect API key is from a different developer account. "
      + `Apple needs a key from the certificate's account to make a profile that lists ${tvName}. Remove this key, then add that one.`, "Change Key");
  }
  if (state === "bad_key") {
    return wrap("Key Not Accepted", "Your certificate is fine, but Apple didn't accept your App Store Connect API key. It may be revoked or mistyped. "
      + `Apple needs a working key to make a profile that lists ${tvName}. Remove this key, then add one from the certificate's account.`, "Change Key");
  }
  return null;
}

/**
 * F626: the kept Apple TV certificate (certs()) a TV's apps are signed with: in date and listing it, else null. One
 * for any app (a "*" App ID) before one app's own, then the one good longest.
 */
export function tvCertFor(certs, tvId) {
  const any = (c) => (c.appId === "*" ? 1 : 0);
  return (certs ?? []).filter((c) => !c.expired && c.tvs?.some((t) => t.id === tvId))
    .sort((a, b) => any(b) - any(a) || String(b.expires ?? "").localeCompare(String(a.expires ?? "")))[0] ?? null;
}

export function appleTv(native) {
  return {
    /**
     * B775: whether a certificate can sign this app for this TV: {state: "ok" | "no_key" | "wrong_team" | "bad_key"};
     * F626: `own` when an Apple TV certificate does, so neither the iPhone's nor a free Apple ID is needed.
     */
    profile: (id, bundleId) => native.call("appletv.profile", { id, bundleId }),
    /** The paired TVs: [{id, name, model, udid, tvos?}]; `tvos` once apps() has reached the TV. */
    list: async () => (await native.call("appletv.list")).tvs,
    /** The TVs showing their pairing screen now: [{id, name, model}]. */
    nearby: async () => (await native.call("appletv.nearby")).tvs,
    /** Pairs with a nearby TV. `onCode` runs when the TV shows its code; answer it with code(). */
    pair: (id, onCode) => native.call("appletv.pair", { id }, (ev) => { if (ev?.step === "code") onCode(); }),
    /** false when it isn't 6 digits, or no pairing waits for a code. */
    code: async (typed) => (await native.call("appletv.code", { code: String(typed) })).ok === true,
    cancelPair: () => native.call("appletv.pairCancel"),
    /** The TV's installed apps: [{bundleID, name, version}]. */
    apps: async (id) => (await native.call("appletv.apps", { id })).apps,
    /** Opens an installed app on the TV. */
    launch: (id, bundleID) => native.call("appletv.launch", { id, bundleID }),
    /**
     * F612a: signs a tvOS IPA for the TV: `what` is {file} (a My IPAs file) or {path}, with {profile} (tvFreeProfile)
     * for a free Apple ID (tvFreeSign does both, extensions too); `onStep("sign", 0...1)`.
     * -> {path, bundleId, originalBundleId, name, version, expires, missingExtensionAppIds}
     */
    sign: (id, what, onStep = () => {}) => native.call("appletv.sign", { id, ...what }, (ev) => { if (ev?.step) onStep(ev.step, ev.done); }),
    /** Installs a signed tvOS IPA, a file of the app's own; `onStep("upload"|"install", 0...1)`. */
    install: (id, path, onStep = () => {}) => native.call("appletv.install", { id, path }, (ev) => { if (ev?.step) onStep(ev.step, ev.done); }),
    /** F627: the notifications to have waiting (core/tvreminders.js), replacing the last ones. */
    remind: (notes) => native.call("appletv.remind", { notes }),
    /**
     * F625: the separate Apple TV certificates kept beside the iPhone's; each call answers those kept now:
     * [{id, name, team, expires, profile, expired, iPhone, unusable, tvs: [{id, name}]}]. `what`: {p12?, password?,
     * profile}, files base64 (B829b: without p12, the profile goes with the iPhone's certificate).
     */
    certs: async () => (await native.call("appletv.cert.list")).certs,
    importCert: async (what) => (await native.call("appletv.cert.import", what)).certs,
    removeCert: async (id) => (await native.call("appletv.cert.remove", { id })).certs,
    /** Drops the pairing; the TVs still paired. */
    forget: async (id) => (await native.call("appletv.forget", { id })).tvs,
  };
}
