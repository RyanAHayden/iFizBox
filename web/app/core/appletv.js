// F612: the page's side of the appletv.* bridge (native/Sources/AppleTV.swift; Lite only). `native` is the backend's
// bridge: call(method, params, onEvent) -> Promise.

/** The code an Apple TV shows, as typed: its 6 digits, else null (the app takes nothing else). */
export function tvCode(typed) {
  const s = String(typed ?? "").replace(/[ -]/g, "");
  return /^[0-9]{6}$/.test(s) ? s : null;
}

export function appleTv(native) {
  return {
    /** The paired TVs: [{id, name, model, udid}]. */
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
    /** Installs a signed tvOS IPA, a file of the app's own; `onStep("upload"|"install", 0...1)`. */
    install: (id, path, onStep = () => {}) => native.call("appletv.install", { id, path }, (ev) => { if (ev?.step) onStep(ev.step, ev.done); }),
    /** Drops the pairing; the TVs still paired. */
    forget: async (id) => (await native.call("appletv.forget", { id })).tvs,
  };
}
