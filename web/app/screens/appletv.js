// F612c: Apple TV (the sideload build only), concept K21. Its pages live under #/home/appletv:
//   appletv         Your Apple TVs, Pair Apple TV, Apps for Apple TV (the sources' tvOS builds)
//   appletv/pair    the TVs showing their pairing screen; a tap pairs one with the code it shows
//   appletv/<id>    one TV: Status, Model, Installed (OPEN / UPDATE, expiry), Update All, Re-sign Apps Now, Forget
// The bridge calls are core/appletv.js's. What the TV doesn't say (when each app expires, which IPA it came from) is
// remembered here, at KEYS.appleTv: {tvs, apps: {tvId: [app]}, installs: {tvId: {bundleID: record}}, updates}.
import { el, grouped, buttonZone } from "../nav/ui.js";
import { format, settingsRoute } from "../router.js";
import { showAlert } from "../nav/alert.js";
import { liveHUD } from "../nav/hud.js";
import { go } from "../nav/go.js";
import { loadStyle } from "../nav/motion.js";
import { catalog } from "../catalog.js";
import { nativeBridge } from "../native.js";
import { libraryCall } from "../signing/library.js";
import { appleTv, tvCertFor, tvCode, tvFreeSign, tvProfileAlert } from "../core/appletv.js";
import { freeProfile, phaseLabel, resignWindow, RESIGN_WINDOW } from "../core/signing.js";
import { settings } from "../settings-store.js";
import { compareVersions } from "../core/apt.js";
import { tvBuilds } from "../core/appbuilds.js";
import { tvReminders } from "../core/tvreminders.js";
import { KEYS } from "../core/storagekeys.js";
import { iconBox, keyedToken } from "./browse.js";
import { NAME } from "../brand.js";

loadStyle("myipas.css"); // .price-btn

export const HOME_SUBTITLE = "Install apps on your Apple TV";
const ROOT = format({ tab: "home", path: ["appletv"] });
const PAIR = format({ tab: "home", path: ["appletv", "pair"] });
const tvHref = (id) => format({ tab: "home", path: ["appletv", id] });
const pkgHref = (row) => format({ tab: "home", path: ["browse", keyedToken(row.id, row.ownSource ? row.key : null)] }); // F624a
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- What is remembered ------------------------------------------------------------------------------------

export function readState(storage = globalThis.localStorage) {
  let s = null;
  try { s = JSON.parse(storage?.getItem(KEYS.appleTv) ?? "null"); } catch { /* unreadable: start over */ }
  return { tvs: s?.tvs ?? [], apps: s?.apps ?? {}, installs: s?.installs ?? {}, updates: s?.updates ?? {} };
}

export function writeState(change, storage = globalThis.localStorage) {
  const s = readState(storage);
  change(s);
  try { storage?.setItem(KEYS.appleTv, JSON.stringify(s)); } catch { /* full: shown again from the TV */ }
  return s;
}

// ---- What the pages show -------------------------------------------------------------------------------------

const MODELS = { "AppleTV5,3": "Apple TV HD", "AppleTV6,2": "Apple TV 4K", "AppleTV11,1": "Apple TV 4K", "AppleTV14,1": "Apple TV 4K" };
export const modelName = (model) => MODELS[model] ?? (model || "Apple TV");

/** The sources' apps with a tvOS build (catalog rows), each with that build's version, not the iPhone's (F624a). */
export const tvRows = (rows) => (rows ?? []).filter((r) => r.tv).map((r) => ({ ...r, version: r.tv }));

/**
 * The TV's apps iFizBox knows: those it installed (their record), those a source's tvOS app matches, and those
 * marked as installed (F659) that the TV doesn't report (`unseen`).
 * -> [{bundleID, name, version, expires, row, record, update, unseen}]
 */
export function installedOn(apps, installs = {}, rows = []) {
  const byBundle = new Map(tvRows(rows).map((r) => [r.bundle ?? r.id, r]));
  const out = [];
  const unseen = Object.entries(installs).filter(([b, r]) => r.marked && !apps?.some((a) => a.bundleID === b))
    .map(([bundleID, r]) => ({ bundleID, name: r.name, version: r.version, unseen: true }));
  for (const a of [...(apps ?? []), ...unseen]) {
    const record = installs[a.bundleID] ?? null;
    const row = byBundle.get(record?.originalBundleId ?? a.bundleID) ?? null;
    if (!record && !row) continue;
    const version = a.version || record?.version || "";
    out.push({ bundleID: a.bundleID, name: row?.name ?? a.name, version, expires: record?.expires ?? null, row, record, unseen: Boolean(a.unseen),
      update: Boolean(row?.version && !row.tvGithub && version && compareVersions(row.version, version) > 0) }); // F650: never by a build the source left out
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function expiryText(expires, now = Date.now()) {
  const at = Date.parse(expires ?? "");
  if (!Number.isFinite(at)) return "";
  if (at <= now) return "expired";
  const days = Math.floor((at - now) / 86400000);
  return days < 1 ? "expires today" : `expires in ${days} day${days === 1 ? "" : "s"}`;
}

export const appSubtitle = (a, now) => a.update ? `${a.version} → ${a.row.version}`
  : [a.version, expiryText(a.expires, now)].filter(Boolean).join(" · ");

/** Home's tile: the paired TVs' names and their updates. */
export function tileSubtitle(state) {
  if (!state.tvs.length) return HOME_SUBTITLE;
  const n = state.tvs.reduce((sum, t) => sum + (state.updates[t.id] ?? 0), 0);
  return `${state.tvs.map((t) => t.name).join(", ")}${n ? ` · ${n} update${n === 1 ? "" : "s"}` : ""}`;
}

export async function homeSubtitle(native = nativeBridge()) {
  const tvs = await appleTv(native).list();
  return tileSubtitle(writeState((s) => { s.tvs = tvs; }));
}

/**
 * F612e: what Changes lists for each Apple TV with updates, from what the TV was last seen with (no need to reach it).
 * `rows`: the catalog's; `ignored`: ids left out. -> [{name, rows}], each row the source's, saying what the TV has.
 */
export function tvUpgrades(state, rows, ignored = []) {
  const skip = new Set(ignored);
  return state.tvs.map((tv) => ({
    name: tv.name,
    rows: installedOn(state.apps[tv.id], state.installs[tv.id], rows)
      .filter((a) => a.update && !skip.has(a.row.id))
      .map((a) => ({ ...a.row, short: `${a.version} installed on ${tv.name}`, change: "upgrade" })),
  })).filter((t) => t.rows.length);
}

/** The bridge's "code: text" as a sentence. */
export function errorWords(e) {
  const message = String(e?.message ?? e);
  // B781: what idevice says about a connection that failed is for the log, not the page
  if (e?.code === "connect_failed" || /\b(Socket|InternalError)\(/.test(message)) {
    return "Couldn't connect to the Apple TV. Wake it, check it's on this Wi-Fi and try again.";
  }
  const text = message.replace(/^[a-z_]+: /, "");
  return text ? text[0].toUpperCase() + text.slice(1) + (/[.!?…]$/.test(text) ? "" : ".") : "Something went wrong.";
}

/** B781: the TV no longer accepts this iPhone's pairing: only pairing again helps. */
export const pairingLost = (e) => e?.code === "pairing_rejected";

// ---- Installing ----------------------------------------------------------------------------------------------

const defaultDeps = (native = nativeBridge()) => ({
  native,
  tvs: appleTv(native),
  library: (method, params, onEvent) => libraryCall(method, params, onEvent, native),
  session: async () => (await import("../signing/freeappid.js")).liveSession(),
  signIn: async () => (await import("../signing/freesignin.js")).openSignIn(),
  history: (id, key) => catalog.history(id, key),
  storage: globalThis.localStorage,
  alert: showAlert,
  go,
  openAccount: async () => (await import("./devaccount.js")).showAccount(go),
  openSigning: async () => go(format(settingsRoute(["signing"]))),
});

// F612d: an app signed under the App Store YouTube's own ID (not a free Apple ID's, which adds the team's).
const YOUTUBE_ID = "com.google.ios.youtube";

// The newest tvOS build's download for a catalog row; `exact` (F612e: a re-sign by itself), `version`'s only.
async function downloadOf(app, deps) {
  if (app.url) return app.url;
  const h = app.row ? await deps.history(app.row.id, app.row.key) : null;
  const v = tvBuilds(app.exact ? h?.versions?.filter((x) => x.version === app.version) : h?.versions).newest;
  if (!v) throw new Error("None of your sources has a tvOS download of this app any more.");
  return v.downloadURL;
}

/**
 * What signs an app for a TV, found without reaching the TV. -> {free} (a free Apple ID does), or null when
 * (B775) no profile can be had, which is said here.
 */
async function signerFor(tv, app, step, deps) {
  // B775: an app too old to answer leaves it to sign()
  const ready = await deps.tvs.profile?.(tv.id, app.bundleId).then((r) => r, () => null);
  // F626: the TV's own certificate signs it: nothing of the iPhone's is asked for
  if (ready?.own) return { free: false };
  const status = await deps.native.call("signing.status", {});
  const free = freeProfile(status);
  if (!free && !status?.identity) throw new Error("Set up signing first: Settings > Signing.");
  const ask = free ? null : tvProfileAlert(ready?.state, tv.name);
  if (!ask) return { free };
  if (deps.quiet) throw new Error(ask.message); // nobody to ask: this app fails, the next is still tried
  step(null);
  const { index } = await deps.alert(ask);
  if (index === 0) await deps.openAccount();
  else if (index === 1) await deps.openSigning(); // F634: the Apple TV Certificate group is there
  return null;
}

/**
 * Downloads (unless the IPA is still in My IPAs), signs and installs one app on a TV, and remembers it.
 * `app`: {name, bundleId, version, row?, url?, file?}; `step(text)` says what it is doing. null when the user
 * closed the free Apple ID's sign-in, or when no profile can be had. `signer`: signerFor()'s, if already asked.
 */
export async function sendApp(tv, app, step = () => {}, deps = defaultDeps(), signer = null) {
  signer ??= await signerFor(tv, app, step, deps);
  if (!signer) return null;
  let session = null;
  if (signer.free) {
    session = await deps.session();
    if (!session) {
      step(null); // the sign-in is a page of its own
      if (await deps.signIn()) session = await deps.session();
      if (!session) return null;
    }
  }
  let file = app.file;
  if (file && !(await deps.library("list", {}))?.ipas?.some((i) => i.file === file)) file = null;
  if (!file) {
    step(`Downloading ${app.name}…`);
    file = (await deps.library("add", { url: await downloadOf(app, deps) }, (ev) => { const l = phaseLabel(ev); if (l) step(l); })).file;
  }
  const percent = (word, done) => `${word}${Number.isFinite(done) && done > 0 ? ` ${Math.round(done * 100)}%` : "…"}`;
  step(`Signing ${app.name}…`);
  const onSign = (_, done) => step(percent(`Signing ${app.name}`, done));
  let signed;
  try {
    signed = session
      ? await tvFreeSign({ tvs: deps.tvs, portal: session.portal, teamId: session.teamId, tv, what: { file },
        bundleId: app.bundleId, name: app.name, onStep: onSign })
      : await deps.tvs.sign(tv.id, { file }, onSign);
  } catch (e) {
    if (e?.kind === "session") session?.end?.();
    throw e;
  }
  const bundleID = signed.bundleId ?? app.bundleId;
  const had = readState(deps.storage).installs[tv.id]?.[bundleID];
  if (bundleID === YOUTUBE_ID && (!had || had.marked)) { // F659: a marked one was signed by someone else
    step(null); // the question, not the HUD
    const a = await deps.alert({ title: "YouTube Is on This Apple TV",
      message: `${app.name} uses the App Store YouTube's ID, so ${tv.name} can't keep both. Delete YouTube on the Apple TV, then install.`,
      buttons: ["I Deleted It", "Cancel"], cancel: 1 });
    if (a.index !== 0) return null;
  }
  step(`Sending to ${tv.name}…`);
  await deps.tvs.install(tv.id, signed.path,
    (s, done) => step(percent(s === "upload" ? `Sending to ${tv.name}` : "Installing", done)));
  const record = { originalBundleId: signed.originalBundleId ?? app.bundleId, name: signed.name ?? app.name,
    version: signed.version ?? app.version, expires: signed.expires ?? null, file, id: app.row?.id, key: app.row?.key };
  writeState((s) => {
    for (const [b, r] of Object.entries(s.installs[tv.id] ?? {})) { // F659: the mark is replaced
      if (r.marked && [app.bundleId, record.originalBundleId].includes(r.originalBundleId)) delete s.installs[tv.id][b];
    }
    (s.installs[tv.id] ??= {})[bundleID] = record;
    const apps = (s.apps[tv.id] ??= []).filter((a) => a.bundleID !== bundleID);
    s.apps[tv.id] = [...apps, { bundleID, name: record.name, version: record.version }];
  }, deps.storage);
  changed();
  await remindTvApps(deps);
  return record;
}

/** What Re-sign Apps Now installs again: what iFizBox installed and the TV still has, as last seen (never a mark). */
export const resignable = (apps, installs = {}) => Object.entries(installs)
  .filter(([b, r]) => !r.marked && (!apps || apps.some((a) => a.bundleID === b))).map(([b, r]) => resignOf(b, r));

/** F612e: under Re-sign Apps Now; signed out, the row above is the fix. F627: `reminds`: Re-sign Reminder is on. */
export const resignFooter = (signedOut, reminds = false) => signedOut
  ? "Apps can't be re-signed automatically until you sign in to your Apple ID. Tap Re-sign Apps Now to sign in."
  : `Apps are also re-signed before they expire, while ${NAME} is open on the same Wi-Fi as this Apple TV.${reminds ? " A notification tells you when to open it." : ""}`;

/** F627: schedules the "open iFizBox to re-sign" notifications again from what the TVs have now. */
export async function remindTvApps(deps = defaultDeps(), { days = resignWindow((k) => settings.get(k)), now = Date.now() } = {}) {
  const notes = tvReminders(readState(deps.storage), { days, now, href: tvHref });
  try { await deps.tvs.remind?.(notes); } catch (e) { console.warn(`Apple TV reminders: ${e?.message ?? e}`); }
}

export async function needsSignIn(native, session = async () => (await import("../signing/freeappid.js")).liveSession()) {
  return freeProfile(await native.call("signing.status", {})) && !(await session());
}

/** F626: whether an Apple TV certificate signs every one of these (resignable()'s apps) for the TV. */
export async function ownSigns(tvs, tvId, apps) {
  const answers = await Promise.all(apps.map((a) => Promise.resolve(tvs.profile?.(tvId, a.bundleId)).catch(() => null)));
  return apps.length > 0 && answers.every((r) => r?.own);
}

/** F626: the TV page's Certificate row: the one its apps are signed with. `status`: signing.status's answer. */
export function certificateRow(certs, tvId, status) {
  const own = tvCertFor(certs, tvId);
  if (own) {
    const name = own.name || "Apple TV Certificate";
    // a profile for some apps only: the others are signed another way. B829d: another app's explicit App ID signs
    // every app (B829a) unless it is a free Apple ID's (pinned)
    const only = own.appId && own.appId !== "*" && (own.pinned || own.appId.endsWith(".*"));
    // B817: the limit is at the end, so the line wraps (style.css .tv-cert)
    return { label: "Certificate", cls: "tv-cert", subtitle: only ? `${name}, for ${own.appId} only` : name };
  }
  return { label: "Certificate", detail: freeProfile(status) ? "Free Apple ID" : status?.identity ? "iPhone's" : "None" };
}

/** F626: the TV page's Device ID group (a seller needs it to make a certificate), with Copy. */
export function deviceIdSection(udid, copy) {
  return { rows: [{ label: "Device ID", subtitle: udid }, { label: "Copy Device ID", cls: "sign-import", onClick: copy }],
    footer: "A seller needs this to make a certificate for this Apple TV." };
}

async function copyId(udid, e) {
  const label = e?.currentTarget?.querySelector?.(".cell-label") ?? null;
  try {
    await navigator.clipboard.writeText(udid);
    if (label) label.textContent = "Copied";
  } catch {
    await showAlert({ title: "Device ID", message: udid, buttons: ["OK"] }); // no clipboard: copy it by hand
  }
}

const updateOf = (a) => ({ name: a.row.name, bundleId: a.row.bundle ?? a.row.id, version: a.row.version, row: a.row });
export const resignOf = (bundleID, r) => ({ name: r.name, bundleId: r.originalBundleId ?? bundleID, version: r.version,
  file: r.file, row: r.id ? { id: r.id, key: r.key } : null });

// ---- Re-signing by itself (F612e) ----------------------------------------------------------------------------

/** Fired on the window when what a TV has changes: Changes and the TV's page draw again. */
export const CHANGED = "ifizbox:appletv";
export const changed = () => globalThis.dispatchEvent?.(new Event(CHANGED));

const DAY = 86400000;

/**
 * The records to sign again now: still on the TV, expired or expiring within `days`, and not made inside that
 * window less than a day ago (`triedAt`). -> [[bundleID, record]]
 */
export function dueToResign(apps, installs = {}, days = RESIGN_WINDOW, now = Date.now()) {
  return Object.entries(installs).filter(([b, r]) => !r.marked && (!apps || apps.some((a) => a.bundleID === b))
    && Date.parse(r.expires) - now <= days * DAY // no date: NaN, never due
    && !(now - r.triedAt < DAY));
}

let running = false; // a run the user started
let auto = null; // the re-sign under way by itself

async function resignAll(deps, days, now) {
  let sent = 0;
  for (const tv of readState(deps.storage).tvs) {
    const due = () => {
      const s = readState(deps.storage);
      return s.tvs.some((t) => t.id === tv.id) ? dueToResign(s.apps[tv.id], s.installs[tv.id], days, now) : [];
    };
    if (!due().length) continue; // nothing to do: the TV isn't even asked
    let apps;
    try { apps = await deps.tvs.apps(tv.id); } catch { continue; } // not on this Wi-Fi
    writeState((s) => { s.apps[tv.id] = apps; }, deps.storage);
    for (const [bundleID, record] of due()) {
      if (running) return sent; // the user's run goes first
      if (!due().some(([b]) => b === bundleID)) continue; // forgotten meanwhile
      try {
        // exact: a re-sign nobody asked for never updates the app
        const next = await sendApp(tv, { ...resignOf(bundleID, record), exact: true }, () => {}, deps);
        if (!next) return sent; // the free Apple ID needs its sign-in, which is never opened from here
        sent++;
        // A signature no newer than the window (free Apple ID, reminder at 7 days) would be signed over and over:
        // it waits a day.
        if (Date.parse(next.expires) - now <= days * DAY) {
          writeState((s) => { for (const r of Object.values(s.installs[tv.id] ?? {})) if (r.file === next.file) r.triedAt = now; }, deps.storage);
        }
      } catch (e) {
        console.warn(`Apple TV re-sign of ${record.name}: ${e?.message ?? e}`);
      }
    }
  }
  return sent;
}

// Never a sign-in page or a question: nobody asked for this.
const quietDeps = () => ({ ...defaultDeps(), quiet: true, signIn: async () => false, alert: async () => ({ index: 1 }) });

/** Signs and installs again what is about to expire on each TV in reach. One at a time. -> how many. */
export function autoResign(deps = quietDeps(), { days = resignWindow((k) => settings.get(k)) || RESIGN_WINDOW, now = Date.now() } = {}) {
  if (running) return Promise.resolve(0);
  // F627: every launch and return comes through here, so the notifications follow what is left to do
  auto ??= resignAll(deps, days, now).finally(() => { auto = null; return remindTvApps(deps, { now }); });
  return auto;
}

// One HUD over a run of apps; a failure says which app and stops.
export async function run(tv, apps, done = "Installed", send = sendApp, open = liveHUD) {
  if (running || !apps.length) return;
  running = true;
  let hud = null, name = "";
  const step = (text) => {
    if (text === null) { hud?.hide(); hud = null; } else if (hud) hud.set(text); else hud = open(text);
  };
  try {
    if (auto) {
      step("Finishing a re-sign…");
      await auto.catch(() => {});
    }
    let sent = 0;
    for (const app of apps) {
      name = app.name;
      step("Connecting…");
      if (!(await send(tv, app, step))) break;
      sent++;
    }
    if (sent === apps.length) hud?.done(done);
    else hud?.hide();
    return sent === apps.length;
  } catch (e) {
    hud?.hide();
    await showAlert({ title: `${name} Wasn't Installed`, message: errorWords(e), buttons: ["OK"] });
  } finally {
    running = false;
  }
}

/** OPEN: starts an installed app on the TV; says why when the TV won't. */
export async function openApp(tv, a, { tvs, alert = showAlert, hud = liveHUD }) {
  if (running) return;
  running = true;
  const wheel = hud("Opening…");
  try {
    await tvs.launch(tv.id, a.bundleID);
    wheel.hide();
  } catch (e) {
    wheel.hide();
    await alert({ title: `${a.name} Didn't Open`,
      message: `${errorWords(e)} You can still choose it on ${tv.name} with the Apple TV Remote.`, buttons: ["OK"] });
  } finally {
    running = false;
  }
}

// ---- From an app's Details page (F612d) ----------------------------------------------------------------------

// The TV already has this version: nothing to send. A copy iFizBox installed counts until it expires; one it didn't,
// by the bundle ID, except YouTube's own (that is the App Store's app: the question in sendApp() is for it).
async function hasAlready(tv, app, deps) {
  const found = Object.entries(readState(deps.storage).installs[tv.id] ?? {}).find(([, r]) => r.originalBundleId === app.bundleId);
  // F659: a marked copy was put there another way: installing replaces it
  if (found && (found[1].marked || Date.parse(found[1].expires) <= Date.now())) return false;
  const id = found ? found[0] : app.bundleId;
  if (!found && id === YOUTUBE_ID) return false;
  const apps = await deps.tvs.apps(tv.id).catch(() => null); // not answering: the install says why
  return Boolean(apps?.some((a) => a.bundleID === id && a.version === app.version));
}

// The paired TV to install on: the only one, or the one chosen; null (after offering to pair) when there's none.
async function chooseTv(app, step, deps) {
  const paired = await deps.tvs.list();
  writeState((s) => { s.tvs = paired; }, deps.storage);
  if (paired.length === 1) return paired[0];
  step(null); // the question, not the HUD
  if (!paired.length) {
    const a = await deps.alert({ title: "No Apple TV Paired", message: `${app.name} runs on Apple TV. Pair one to install it.`,
      buttons: ["Pair Apple TV", "Cancel"], cancel: 1 });
    if (a.index === 0) deps.go(PAIR);
    return null;
  }
  const a = await deps.alert({ title: `Install ${app.name}`, message: "On which Apple TV?",
    buttons: [...paired.map((t) => t.name), "Cancel"], cancel: paired.length });
  const tv = paired[a.index] ?? null;
  if (tv) step("Connecting…");
  return tv;
}

/**
 * Install on an Apple TV: which one (or pair one first), then sendApp(), all under run()'s HUD, which is up from
 * the tap (B828). The profile is asked about before the TV is reached. `app` as sendApp's.
 */
export async function installOnTv(app, deps = defaultDeps(), hud = run) {
  return await hud(null, [app], "Installed", async (_, a, step) => { // B823: true once it landed
    const tv = await chooseTv(a, step, deps);
    const signer = tv && await signerFor(tv, a, step, deps);
    if (!signer) return null;
    if (await hasAlready(tv, a, deps)) {
      step(null);
      await deps.alert({ title: `${a.name} Is Up to Date`, message: `${tv.name} already has ${a.version}.`, buttons: ["OK"] });
      return null;
    }
    return sendApp(tv, a, step, deps, signer);
  });
}

// ---- Pairing ---------------------------------------------------------------------------------------------------

/** Pairs a nearby TV, asking for the code it shows. -> the paired TV, or null. */
export async function pairTv(tv, { tvs, alert = showAlert, hud = liveHUD }) {
  let wheel = hud("Connecting…");
  const over = new AbortController();
  let asked, paired = null, failed = null, settled = false;
  const code = new Promise((r) => { asked = r; });
  const done = tvs.pair(tv.id, () => asked()).then((t) => { paired = t; }, (e) => { failed = e; })
    .then(() => { settled = true; over.abort(); });
  await Promise.race([code, done]);
  wheel.hide();
  let message = "Enter the code shown on the Apple TV.";
  while (!settled) {
    const a = await alert({ title: `Pair with ${tv.name}`, message, input: { placeholder: "Code", type: "tel" },
      buttons: ["Cancel", "Pair"], cancel: 0, signal: over.signal });
    if (settled) break;
    if (a.index !== 1) {
      await tvs.cancelPair();
      await done;
      return null;
    }
    const typed = tvCode(a.value);
    if (!typed) message = "Type the 6 digits the Apple TV shows.";
    else if (await tvs.code(typed)) {
      wheel = hud("Pairing…");
      await done;
      wheel.hide();
    } else message = "The Apple TV didn't take the code. Try again, or Cancel and start over.";
  }
  if (failed) {
    await alert({ title: "Pairing Failed", message: errorWords(failed), buttons: ["OK"] });
    return null;
  }
  return paired;
}

// ---- Pages -----------------------------------------------------------------------------------------------------

export function nav(route) {
  const [, id] = route.path;
  if (id === "pair") return { title: "Pair Apple TV" };
  if (id) return { title: readState().tvs.find((t) => t.id === id)?.name ?? "Apple TV" };
  return { title: "Apple TV" };
}

export function render(body, route) {
  const [, id] = route.path;
  const page = el("div", "appletv-page");
  body.append(page);
  if (id === "pair") pairPage(page);
  else if (id) tvPage(page, id);
  else rootPage(page);
}

// Calls `again` each time the hash comes back to `href`, for as long as the page is kept.
function onReturn(page, href, again) {
  const on = () => {
    if (!page.isConnected) return removeEventListener("hashchange", on);
    if (location.hash === href) again();
  };
  addEventListener("hashchange", on);
}

// The sources' tvOS apps: what the catalog has now, then again once every source has loaded.
async function loadRows(show) {
  const read = () => catalog.partial.collection("tvos").then(tvRows).catch(() => []); // F624a
  const now = await read();
  if (now.length) show(now);
  await catalog.ensure().catch(() => {});
  show(await read());
}

const glyph = { cls: "home-glyph glyph-appletv" };

// A group whose rows are built here (icons and buttons grouped() has no words for).
function group(header, items, footer = null) {
  const g = el("div", "group");
  if (header) g.append(el("h2", "group-header", header));
  const ul = el("ul", "table grouped");
  ul.append(...items);
  g.append(ul);
  if (footer) g.append(el("p", "group-footer", footer));
  return g;
}

// A package cell: icon, name, a line under it; opens the app's details, with an optional button on its right.
function appCell(a, subtitle, button = null) {
  const li = el("li", "cell browse-icon-row");
  const link = el("a", "cell-inner");
  if (a.row) { link.href = pkgHref(a.row);if (!button) link.classList.add("chevron"); }
  link.append(iconBox(a.row ?? { id: a.bundleID, name: a.name }, "cell-icon"));
  const text = el("span", "cell-text");
  text.append(el("span", "cell-label", a.name), el("span", "cell-subtitle", subtitle));
  link.append(text);
  li.append(link);
  if (button) { li.classList.add("tv-btn-row"); buttonZone(li, button); }
  return li;
}

function rootPage(page) {
  const native = nativeBridge();
  let rows = null;
  const draw = () => {
    // the updates, counted from each TV's last seen apps (Home's line reads them too)
    const state = rows ? writeState((s) => {
      for (const tv of s.tvs) s.updates[tv.id] = installedOn(s.apps[tv.id], s.installs[tv.id], rows).filter((a) => a.update).length;
    }) : readState();
    const tvs = state.tvs.map((tv) => {
      const n = state.updates[tv.id] ?? 0;
      const k = installedOn(state.apps[tv.id], state.installs[tv.id], rows ?? []).length;
      return { label: tv.name, subtitle: modelName(tv.model), icon: glyph, href: tvHref(tv.id),
        ...(n ? { badge: String(n) } : state.apps[tv.id] && rows ? { detail: `${k} app${k === 1 ? "" : "s"}` } : {}) };
    });
    const top = grouped([
      { header: "Your Apple TVs", rows: tvs.length ? tvs : [{ label: "None Paired" }] },
      { rows: [{ label: "Pair Apple TV", href: PAIR }], footer: "Pair each Apple TV once. Its apps then install and update over Wi-Fi." },
    ]);
    const apps = rows?.length
      ? group("Apps for Apple TV", rows.map((r) => appCell({ row: r, name: r.name }, r.short || r.version)), "The tvOS apps in your sources.")
      : grouped([{ header: "Apps for Apple TV", rows: [{ label: rows ? "None Yet" : "Loading…" }],
        footer: rows ? "Add a source with tvOS apps to list them here." : "" }]);
    page.replaceChildren(top, apps);
  };
  const refresh = async () => {
    draw();
    const tvs = await appleTv(native).list().catch(() => null);
    if (tvs) writeState((s) => { s.tvs = tvs; });
    await loadRows((r) => { rows = r; draw(); });
  };
  refresh();
  onReturn(page, ROOT, refresh);
  // F628: a tvOS build the source didn't label, found in the background
  const off = catalog.onGenres?.(() => {
    if (!page.isConnected) return off();
    loadRows((r) => { rows = r; draw(); });
  });
}

function tvPage(page, id) {
  const native = nativeBridge();
  const tvs = appleTv(native);
  let tv = readState().tvs.find((t) => t.id === id) ?? null;
  let rows = null, status = "Connecting…", problem = "", lost = false, signedOut = false, blocked = false;
  // F627: notifications off in iOS Settings: the footer doesn't promise one
  native.call("app.notifyStatus", {}).then((s) => { blocked = s?.status === "denied"; if (blocked && page.isConnected) draw(); }).catch(() => {});
  // F612e: a free Apple ID without its sign-in can't re-sign by itself
  // F626: which certificate the TV's apps are signed with, and whether re-signing waits for a sign-in; read again on
  // each return (Settings may have changed both)
  let signing = null;
  const readSigning = async () => {
    const [certs, st, out] = await Promise.all([tvs.certs().catch(() => []),
      native.call("signing.status", {}).catch(() => null), needsSignIn(native).catch(() => false)]);
    signing = { certs: certs ?? [], status: st };
    const state = readState();
    signedOut = out && !(await ownSigns(tvs, id, resignable(state.apps[id], state.installs[id])));
    if (page.isConnected) draw();
  };
  readSigning();
  onReturn(page, tvHref(id), readSigning);

  const draw = () => {
    if (!tv) return page.replaceChildren(grouped([{ rows: [{ label: "Not Paired" }] }]));
    const state = readState();
    const mine = installedOn(state.apps[id], state.installs[id], rows ?? []);
    const ups = mine.filter((a) => a.update);
    if (rows) writeState((s) => { s.updates[id] = ups.length; });
    const then = async (apps, done) => { await run(tv, apps, done); if (page.isConnected) draw(); };
    const out = [grouped([{ rows: [{ label: "Status", detail: status }, { label: "Model", detail: modelName(tv.model) },
      ...(tv.tvos ? [{ label: "tvOS", detail: tv.tvos }] : []),
      ...(signing ? [certificateRow(signing.certs, id, signing.status)] : []),
      ...(lost ? [{ label: "Pair Again", href: PAIR }] : problem ? [{ label: "Try Again", onClick: () => refresh() }] : [])],
      footer: problem || null }])];
    if (mine.length) {
      out.push(group("Installed", mine.map((a) => {
        if (a.unseen && !a.update) return appCell(a, appSubtitle(a)); // F659: the TV has no such ID to open
        const button = el("button", "price-btn", a.update ? "UPDATE" : "OPEN");
        button.type = "button";
        button.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (a.update) then([updateOf(a)]);
          else openApp(tv, a, { tvs });
        });
        return appCell(a, appSubtitle(a), button);
      })));
    } else {
      // never heard from it and it isn't answering: not loading, not known
      const none = rows && state.apps[id];
      out.push(grouped([{ header: "Installed", rows: [{ label: none ? "No Apps Yet" : problem ? "Not Known Yet" : "Loading…" }],
        footer: none ? "Apps for Apple TV from your sources show here once installed." : null }]));
    }
    const records = resignable(state.apps[id], state.installs[id]);
    out.push(grouped([
      ...(ups.length ? [{ rows: [{ label: `Update All (${ups.length})`, onClick: () => then(ups.map(updateOf)) }] }] : []),
      ...(records.length ? [{ rows: [{ label: "Re-sign Apps Now", onClick: () => then(records, "Done") }],
        footer: resignFooter(signedOut, !blocked && resignWindow((k) => settings.get(k)) > 0) }] : []),
      ...(tv.udid ? [deviceIdSection(tv.udid, (e) => copyId(tv.udid, e))] : []), // F626
      { rows: [{ label: "Forget This Apple TV", onClick: forget }] },
    ]));
    page.replaceChildren(...out);
  };

  const forget = async () => {
    const a = await showAlert({ title: `Forget ${tv.name}?`, message: "Its apps stay on the Apple TV until they expire. Pair it again to update them.",
      buttons: ["Cancel", "Forget"], cancel: 0, colors: { 1: "red" } });
    if (a.index !== 1) return;
    try {
      const left = await tvs.forget(id);
      writeState((s) => { s.tvs = left; delete s.apps[id]; delete s.installs[id]; delete s.updates[id]; });
      remindTvApps();
    } catch (e) {
      await showAlert({ title: "Not Forgotten", message: errorWords(e), buttons: ["OK"] });
      return;
    }
    go(ROOT);
  };

  const refresh = async () => {
    status = "Connecting…";
    problem = "";
    lost = false;
    draw();
    const list = await tvs.list().catch(() => null);
    if (list) {
      writeState((s) => { s.tvs = list; });
      tv = list.find((t) => t.id === id) ?? null;
    }
    const loading = loadRows((r) => { rows = r; if (page.isConnected) draw(); });
    if (tv) {
      try {
        const apps = await tvs.apps(id);
        writeState((s) => { s.apps[id] = apps; });
        status = "Connected";
        // reaching the TV is when the app learns its tvOS version: read the list again for that row
        const now = await tvs.list().catch(() => null);
        if (now) {
          writeState((s) => { s.tvs = now; });
          tv = now.find((t) => t.id === id) ?? tv;
        }
      } catch (e) {
        status = "Not Connected";
        problem = errorWords(e);
        lost = pairingLost(e);
      }
    }
    await loading;
    if (page.isConnected) draw();
  };
  refresh();
  onReturn(page, tvHref(id), () => { if (lost) refresh(); }); // B781: paired again meanwhile
  const redraw = () => {
    if (!page.isConnected) return removeEventListener(CHANGED, redraw);
    draw();
  };
  globalThis.addEventListener?.(CHANGED, redraw);
}

function pairPage(page) {
  const tvs = appleTv(nativeBridge());
  let found = null, problem = "", pairing = false, shown = false;
  const draw = () => page.replaceChildren(grouped([{ header: "Apple TVs Nearby",
    rows: found?.length
      ? found.map((t) => ({ label: t.name, subtitle: modelName(t.model), icon: glyph, onClick: () => pick(t) }))
      : [{ label: "Looking…" }],
    footer: problem || "On the Apple TV, open Settings > Remotes and Devices > Remote App and Devices, and stay on that screen." }]));
  const pick = async (t) => {
    if (pairing) return;
    pairing = true;
    const tv = await pairTv(t, { tvs }).finally(() => { pairing = false; });
    if (!tv) return;
    writeState((s) => { s.tvs = [...s.tvs.filter((x) => x.id !== tv.id), tv]; });
    go(tvHref(tv.id));
  };
  // Looks again while the page is the one shown (each look takes the shell about 2 s).
  const look = async () => {
    for (;;) {
      if (page.isConnected) shown = true;
      else if (shown) return;
      if (!pairing && location.hash === PAIR) {
        let next = [], why = "";
        try { next = await tvs.nearby(); } catch (e) { why = errorWords(e); }
        if (!found || why !== problem || JSON.stringify(next) !== JSON.stringify(found)) {
          found = next;
          problem = why;
          draw();
        }
      }
      await wait(1000);
    }
  };
  draw();
  look();
}
