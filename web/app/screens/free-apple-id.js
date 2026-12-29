// F254: Use a Free Apple ID, on the website's Settings > Signing page (under the certificate walkthrough; the
// certificate route stays recommended). Shown only when the Worker's Apple relay is on (GET /apple/status).
//
// Flow (user 2026-11-19): Apple ID + password -> a code screen when Apple asks for two-factor -> setup runs by itself
// as a live checklist (core/freeroute.js runSetup: register This iPhone, reuse or make the certificate, the App ID,
// the profile; a spinner then a tick and a summary, later steps grey) and stops to ask only at Apple's certificate
// limit -> ready: the Developer Mode + Trust note and Save for the App. iOS refuses free-profile apps from a website
// (R32: MIInstallerErrorDomain 111), so the website doesn't install on this route: the app on the phone does.
// Every sign-in error is an iOS 6 alert (nav/alert.js) worded by core/gsa.js signInAlert.
//
//   await relayAvailable({ fetcher })    the relay answers /apple/status (cached per page load)
//   loadFreeIdentity(store) / saveFreeIdentity(id, store) / forgetFreeIdentity(store)
//                                        the development key + certificate (.p12, its password), the last profile and
//                                        the team, kept in this browser (localStorage) for the certificate's year
//   handoffFiles(id)                     [{ name, data }]: the .p12, .mobileprovision and password.txt the app's
//                                        Select All Files imports (as one .zip: handoffZip)
//   checklist(states)                    pure: the setup rows [{ id, title, state, summary }] in order
//   signInFailure(e, now)                pure: { alert, keepEmail, clearPassword, stayOnCode, waitUntil, link }
//   freeRouteBlock({ alert, store, native })
//                                        the Signing page's Free Apple ID group, expanding into the flow in place
//
// In the sideload app (`native`: the bridge; Settings > Installation & Signing > Certificate) the same flow runs with
// no relay: Apple and the anisette server are asked straight from the phone through the shell's net.request
// (nativeTransport: no CORS, and the Worker's relay refuses other origins), the provisioning WebSocket goes straight
// to the anisette server (directWsUrl), the UDID is the shell's (device.info), and Ready puts the certificate and
// profile into the Keychain (signing.import) as the app's signing identity: no Save for the App, no computer install.
//   nativeTransport(native)              gsa.js's transport over net.request
//   directWsUrl(server)                  wss://<anisette server>/v3/provisioning_session
//   APP_FOOTERS                          the app's wording of the footers that name the website or the browser
//   await adoptBundledFreeId({ native, store })
//                                        after a computer install: the record it carried (web/free-id.json) under
//                                        FREE_KEY, so the group and its Refresh Profile show (app.js, every launch)
//   await freeIdAtLaunch({ native, store }) / finishSetupFromLink(url, { native, store })
//                                        F460b: a sealed record: the launch's Finish Setup alert, and the link's key
// SPDX-License-Identifier: GPL-3.0-or-later
import { grouped, el } from "../nav/ui.js";
import { NAME, BUNDLE_ID, DOMAIN } from "../brand.js";
import { openRecord } from "../core/websign.js"; // F460b
import { showAlert } from "../nav/alert.js";
import { relayTransport, relayWsUrl, anisetteV3, AppleIdSession, DevPortal, signInAlert, b64encode, b64decode } from "../core/gsa.js";
import { hostOf, hostBundleId, hostOfAppId, HOSTS, HOST_HEADER, HOST_LABEL, HOST_FOOTER_ON, HOST_FOOTER_OFF, runSetup, refreshApps, pickTeam, setupError, SETUP_STEPS, otherTool, freeExpiry, savedCertListed } from "../core/freeroute.js";
import { createSwitch } from "../nav/switch.js"; // F518
import { progressHUD } from "../nav/progress.js"; // F458
import { appIdsGroup, forgetDeletedApps } from "./app-ids.js"; // F463d
import { storedZip } from "../core/freecert.js";
import { parseProfile } from "../core/signing.js";
import { storedUdid, udidPending, watchUdid, canFindUdid, FIND_UDID, UDID_PAGE, UDID_WAITING } from "./signing.js";
import { format, settingsRoute } from "../router.js";
import { computerInstallBlock, resetComputerInstall, finishSetupSection, ensureCertificate } from "./computer-install.js"; // F436
import { loadStyle } from "../nav/motion.js";
import { nextSteps, nextStepsGroups } from "./free-next.js"; // F481
import { go, back } from "../nav/go.js"; // F479
import { easeOut, TOP_MS } from "../nav/tabbar.js";
import { KEYS } from "../core/storagekeys.js";
import { nativeBridge } from "../native.js";
import { guideSupported, openGuide, trustGuide, OPEN_SETTINGS } from "../core/devguide.js"; // F633
import { saveSession, loadSession, dropSession } from "../signing/freekeep.js"; // F614

export const FREE_KEY = KEYS.freeid;
const ANISETTE_KEY = KEYS.freeidAnisette;
const WAIT_KEY = KEYS.freeidWait;

const local = (store) => {
  if (store !== undefined) return store;
  try { return globalThis.localStorage ?? null; } catch { return null; }
};
const readJson = (store, k) => { try { return JSON.parse(local(store)?.getItem(k) ?? "null"); } catch { return null; } };
const writeJson = (store, k, v) => { try { v == null ? local(store)?.removeItem(k) : local(store)?.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } };

let relayAnswer = null;
export function relayAvailable({ fetcher = globalThis.fetch, origin = globalThis.location?.origin ?? "" } = {}) {
  relayAnswer ??= (async () => {
    try {
      const r = await fetcher(`${origin}/apple/status`, { cache: "no-store", credentials: "omit" });
      return r.ok && (await r.json())?.on === true;
    } catch { return false; }
  })();
  return relayAnswer;
}
export const resetRelayAnswer = () => { relayAnswer = null; };

// The app's transport: the shell makes the request (Paid.swift net.request: https, GET/POST/PUT, text bodies, which
// every GSA, developer-portal and anisette request is). Apple's status comes back as is; a bridge error throws.
const td = new TextDecoder();
export function nativeTransport(native) {
  return async ({ url, method = "GET", headers = {}, body }) => {
    const r = await native.call("net.request", { url, method, headers,
      ...(body != null ? { body: typeof body === "string" ? body : td.decode(body) } : {}) });
    const h = Object.fromEntries(Object.entries(r?.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    return { status: Number(r?.status ?? 0), headers: { "content-type": h["content-type"] ?? "" }, body: r?.body ? b64decode(r.body) : new Uint8Array(0) };
  };
}
// Anisette provisioning straight to the server (a WebSocket has no CORS; the website relays it only to stay on its origin).
export const directWsUrl = (server) => `${String(server).replace(/\/+$/, "").replace(/^http/, "ws")}/v3/provisioning_session`;

// The phone for Register This iPhone, in the app: the shell's UDID (paired, or MobileGestalt), else why not.
async function nativePhone(native) {
  try {
    const r = await native.call("device.info", {});
    return r?.udid ? { udid: r.udid, product: r.model ?? null } : null;
  } catch (e) {
    throw Object.assign(new Error(String(e?.message ?? e).replace(/^device:\s*/, "")), { kind: "no-udid", step: "device", native: true });
  }
}

export function loadFreeIdentity(store) {
  const j = readJson(store, FREE_KEY);
  if (!j?.p12 || !j?.teamId) return null;
  try {
    return { ...j, p12: b64decode(j.p12), profile: j.profile ? b64decode(j.profile) : null,
      expires: j.expires ? new Date(j.expires) : null };
  } catch { return null; }
}
// The record kept under FREE_KEY (JSON-ready: base64 for the bytes); the computer install carries it too (FREE_ID_FILE).
export const freeRecord = (id) => ({ teamId: id.teamId, teamName: id.teamName ?? null, serial: id.serial, password: id.password,
  p12: b64encode(id.p12), expires: id.expires ? new Date(id.expires).toISOString() : null,
  profile: id.profile ? b64encode(id.profile) : null, appId: id.appId ?? null });
export function saveFreeIdentity(id, store) { writeJson(store, FREE_KEY, freeRecord(id)); }
export const forgetFreeIdentity = (store) => { writeJson(store, FREE_KEY, null); writeJson(store, KEYS.freeidKey, null); }; // F460

// B474: an app installed by a computer install has the Free Apple ID's identity in its Keychain (BundledIdentity) but
// nothing under FREE_KEY, so Signing hid the Free Apple ID group (settings.js freeInUse) and with it Sign In Again /
// Refresh Profile. The signed app also carries the website's record (web/free-id.json, websign-job.js bring.freeId):
// take it while the Keychain's certificate is that record's (same serial), once per file. True: taken.
// F460b: a computer install's file is sealed (core/websign.js sealRecord) and the app has no certificate for it: with
// the key from ifizbox://free-id#<key> the record is opened and its certificate imported (adoptSealed).
export const FREE_ID_URL = "free-id.json";
const BUNDLED_KEY = KEYS.freeidBundled;
const isSealed = (file) => file?.v === 1 && Boolean(file.iv && file.data);
const sealedMark = (file) => `sealed:${file.iv}`;
async function bundledText(fetcher) {
  const r = await fetcher(FREE_ID_URL, { cache: "no-store" });
  return r?.ok ? r.text() : null;
}
// The Keychain takes the record's certificate; bundled: true has the shell keep a held one unless the file's rules
// replace it (SignBridge, BundledIdentity.replacesIdentity / replacesProfile). Marked once the record is taken.
async function adoptSealed({ native, store, text, key }) {
  const mark = sealedMark(JSON.parse(text));
  if (readJson(store, BUNDLED_KEY) === mark) return false;
  const rec = await openRecord(text, key); // throws on a wrong key
  if (!rec?.p12 || !rec?.profile || !rec?.teamId || !rec?.serial) return false;
  const st = await native.call("signing.import", { ...importParams({ p12: b64decode(rec.p12),
    profile: b64decode(rec.profile), password: rec.password }), bundled: true });
  if (!sameSerial(st?.identity?.serial, rec.serial)) return false; // another certificate stays; not marked, as a plain file
  writeJson(store, BUNDLED_KEY, mark);
  writeJson(store, FREE_KEY, rec);
  globalThis.dispatchEvent?.(new CustomEvent("ifizbox:signing-status", { detail: st.identity })); // Home's tile
  return true;
}
export async function adoptBundledFreeId({ native, store, fetcher = globalThis.fetch, key = null } = {}) {
  if (!native?.call) return false;
  try {
    const text = await bundledText(fetcher);
    if (text == null) return false;
    const rec = JSON.parse(text);
    if (isSealed(rec)) return key ? await adoptSealed({ native, store, text, key }) : false;
    if (!rec?.p12 || !rec?.teamId || !rec?.serial) return false;
    const mark = `${rec.serial}:${rec.profile?.length ?? 0}:${rec.profile?.slice(-32) ?? ""}`;
    if (readJson(store, BUNDLED_KEY) === mark) return false;
    const st = await native.call("signing.status", {});
    if (!sameSerial(st?.identity?.serial, rec.serial)) return false;
    writeJson(store, FREE_KEY, rec);
    writeJson(store, BUNDLED_KEY, mark);
    return true;
  } catch { return false; } // no file (not a computer install), or the signer didn't answer: next launch asks again
}

// F460b: the sealed file this copy carries and hasn't taken yet, else null.
async function waitingSealed({ store, fetcher }) {
  try {
    const file = JSON.parse((await bundledText(fetcher)) ?? "null");
    return isSealed(file) && readJson(store, BUNDLED_KEY) !== sealedMark(file) ? file : null;
  } catch { return null; }
}

export const FINISH_PAGE = `https://${DOMAIN}/${format(settingsRoute(["signing"]))}`;
export const FINISH_ASK = { title: "Finish Setup",
  message: `Open ${DOMAIN} in Safari and tap Finish Setup to give ${NAME} your certificate.` };
export const FINISH_DONE = { title: "Setup Finished", message: "Your certificate is on this iPhone." };
export const FINISH_FAILED = { title: "Setup Not Finished",
  message: "That link didn't give this iPhone a certificate. Sign in with your Apple ID in Settings > Signing." };

// F483: the setup command left the record's key in the app's container (the shell's signing.finishKey): the record is
// opened here and "Setup Finished" says so, with no trip to Safari. The key is forgotten once the record is taken. When
// it can't be (a wrong key, the Keychain), the launch goes on to the Finish Setup alert as before. True: taken.
async function takeHandedKey({ native, store, fetcher, alert, file }) {
  let key;
  try { key = (await native.call("signing.finishKey", {}))?.key; } catch { return false; } // an app without it
  if (!key) return false;
  let done = false;
  try { done = await adoptBundledFreeId({ native, store, fetcher, key }); } catch { done = false; }
  if (done) {
    await native.call("signing.finishKey", { forget: true }).catch(() => {});
    writeJson(store, KEYS.freeidAsked, sealedMark(file));
    await alert({ ...FINISH_DONE, buttons: ["OK"], cancel: 0 });
  }
  return done;
}

// The launch (app.js, after any link that opened the app): a plain record is taken as before; a sealed one the
// sideload app can't open by itself says where to finish, once per file.
export async function freeIdAtLaunch({ native, store, fetcher = globalThis.fetch, alert = showAlert, sideload = true } = {}) {
  if (!native?.call) return;
  if (await adoptBundledFreeId({ native, store, fetcher }) || !sideload) return;
  const file = await waitingSealed({ store, fetcher });
  if (!file) return;
  if (await takeHandedKey({ native, store, fetcher, alert, file })) return; // F483: the setup command left the key here
  if (readJson(store, KEYS.freeidAsked) === sealedMark(file)) return;
  writeJson(store, KEYS.freeidAsked, sealedMark(file));
  const { index } = await alert({ ...FINISH_ASK, buttons: ["Not Now", `Open ${DOMAIN}`], cancel: 0 });
  if (index === 1) await native.call("app.openURL", { url: FINISH_PAGE }).catch(() => {});
}

// ifizbox://free-id#<key> (incoming.js). Nothing to do (no sealed file, or taken already): nothing said.
export async function finishSetupFromLink(url, { native, store, fetcher = globalThis.fetch, alert = showAlert } = {}) {
  const file = native?.call ? await waitingSealed({ store, fetcher }) : null;
  if (!file) return false;
  writeJson(store, KEYS.freeidAsked, sealedMark(file)); // they've been to the website: no launch alert on top
  const key = String(url).split("#")[1] ?? "";
  const done = Boolean(key) && await adoptBundledFreeId({ native, store, fetcher, key });
  await alert({ ...(done ? FINISH_DONE : FINISH_FAILED), buttons: ["OK"], cancel: 0 });
  return done;
}

const te = new TextEncoder();
export function handoffFiles(id) {
  const base = `${NAME} Free Apple ID`;
  const files = [{ name: `${base}.p12`, data: id.p12 }, { name: "password.txt", data: te.encode(id.password) }];
  if (id.profile) files.push({ name: `${base}.mobileprovision`, data: id.profile });
  return files;
}
export const handoffZip = (id) => storedZip(handoffFiles(id));

// Setup rows in SETUP_STEPS order: { id, title, state: "waiting" | "running" | "done" | "failed", summary }.
export function checklist(states = {}) {
  return SETUP_STEPS.map((s) => ({ id: s.id, title: s.title, state: states[s.id]?.state ?? "waiting", summary: states[s.id]?.summary ?? "" }));
}

// What a sign-in failure does to the page (user 2026-11-19): Incorrect Password keeps the Apple ID and clears and
// focuses the password; Incorrect Code keeps the code screen; Locked links iforgot.apple.com; -36607 waits.
export function signInFailure(e, now = new Date()) {
  const a = signInAlert(e, { now });
  return {
    alert: a,
    keepEmail: true,
    clearPassword: a.kind === "wrong-password",
    stayOnCode: a.kind === "wrong-code",
    waitUntil: a.waitUntil ?? null,
    link: a.kind === "locked" ? "https://iforgot.apple.com" : null,
  };
}
const AGREEMENT_URL = "https://developer.apple.com/account";

// ---- the flow's state (kept across redraws of the Signing page) ----
const flow = { view: "signin", email: "", busy: false, steps: {}, session: null, portal: null, team: null, phone: null, sms: null,
  details: false, // F481: Ready's Details open
  kept: null, // the app: true once Ready's signing.import worked, false when it failed (Use for Signing tries again)
  auth: null, running: false }; // B473: the portal's token for keepFreeSession; setup is running

// B473: the website's detour to Find This iPhone's UDID (Register This iPhone failed: no UDID) can reload the page, which
// would lose the Apple sign-in. While on that detour the developer-portal session (the Xcode app token, its adsid, the
// team, the Apple ID's name) is kept in this browser for at most 30 minutes (or the token's own expiry, if sooner),
// and setup goes on with it when the page comes back. No password is kept. Dropped once setup is done, on Sign Out
// and on Forget.
//   keepFreeSession(s, store, now) / keptFreeSession(store, now) / dropFreeSession(store)
//   udidDetour(steps, { udid, native, pending, can, href })   pure: the group under the checklist that offers
//                                        Find This iPhone's UDID, or null
export const FREE_SESSION_KEY = KEYS.freeidSession;
const SESSION_MS = 30 * 60 * 1000;
export function keepFreeSession({ token, adsid, team, email = "", expiry = null }, store, now = Date.now()) {
  if (!token || !adsid || !team?.teamId) return;
  const exp = Number(expiry) > 0 && Number(expiry) < 1e12 ? Number(expiry) * 1000 : Number(expiry); // seconds or ms
  const until = exp > now ? Math.min(exp, now + SESSION_MS) : now + SESSION_MS;
  writeJson(store, FREE_SESSION_KEY, { token, adsid, team: { teamId: team.teamId, name: team.name ?? null }, email, until });
}
export function keptFreeSession(store, now = Date.now()) {
  const s = readJson(store, FREE_SESSION_KEY);
  if (!s) return null;
  if (!s.token || !s.adsid || !s.team?.teamId || !(Number(s.until) > now)) { writeJson(store, FREE_SESSION_KEY, null); return null; }
  return s;
}
export const dropFreeSession = (store) => writeJson(store, FREE_SESSION_KEY, null);

export const FREE_UDID_FOOTER = "Register This iPhone needs its UDID. You stay signed in while you find it.";
export const FREE_UDID_ELSEWHERE = "Register This iPhone needs its UDID: open this page on the iPhone to find it.";
export function udidDetour(steps = {}, { udid = null, native = false, pending = false, can = true, href = null } = {}) {
  if (native || udid || steps.device?.state !== "failed") return null;
  if (!can) return { rows: [], footer: FREE_UDID_ELSEWHERE };
  return { rows: [{ label: FIND_UDID, href, ...(pending ? { detail: "Waiting" } : {}) }], footer: pending ? UDID_WAITING : FREE_UDID_FOOTER };
}

// B502a1: Apple's session while the page has one, for each app's own App ID (signing/freeappid.js). The sideload app
// keeps it in the Keychain too (F614, signing/freekeep.js) and restores it at launch.
export const freeSession = () => (flow.portal && flow.team?.teamId ? { portal: flow.portal, teamId: flow.team.teamId } : null);
let drops = 0; // F614: a restore still reading the Keychain when the session is dropped mustn't bring it back
const forgetSession = (native) => { drops += 1; return dropSession(native); };
// Apple ended it, or the certificate was removed: Ready says Sign In Again
export const endFreeSession = (native = nativeBridge()) => { flow.portal = null; flow.session = null; return forgetSession(native); };

// F614: the kept sign-in back into this page (freekeep.js restoreAtLaunch). True once freeSession() has it.
export async function restoreFreeSession({ native, store } = {}) {
  const epoch = drops;
  const s = await loadSession(native);
  if (!s || flow.portal || epoch !== drops) return false;
  flow.transport = nativeTransport(native);
  flow.anisette = anisetteV3({ transport: flow.transport, storage: anisetteStore(store), wsUrl: directWsUrl });
  flow.portal = new DevPortal({ transport: flow.transport, anisette: flow.anisette, token: s.token, adsid: s.adsid });
  flow.team = s.team;
  redrawBlocks();
  return true;
}
// B735: signed in and set up, the Keychain's identity too (signing/freesignin.js closes its sheet)
export const freeSetupDone = () => Boolean(freeSession()) && !flow.running && (flow.view === "ready" || flow.view === "devmode");

function anisetteStore(store) {
  return { load: () => readJson(store, ANISETTE_KEY), save: (s) => writeJson(store, ANISETTE_KEY, s) };
}

function field({ type = "text", placeholder = "", value = "", label, cls = "" }) {
  const li = el("li", `cell free-field ${cls}`.trim());
  const row = el("label", "cell-inner");
  const input = Object.assign(el("input", "sign-value sign-field free-input"), { type, placeholder, value });
  input.autocomplete = type === "password" ? "current-password" : type === "email" ? "username" : "one-time-code";
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.spellcheck = false;
  input.setAttribute("aria-label", label);
  if (type === "tel") input.inputMode = "numeric";
  row.append(input);
  li.append(row);
  return { li, input };
}

function table(header, ...cells) {
  const g = el("div", "group");
  g.append(el("h2", "group-header", header));
  const ul = el("ul", "table grouped");
  ul.append(...cells);
  g.append(ul);
  return g;
}

function button(label, onClick, cls = "", footer = null) {
  return grouped([{ rows: [{ label, onClick, cls: cls || "free-button" }], footer }]); // ui.js takes one class per row
}

// B369: Sign In's and Verify's buttons as one row, Cancel left and the action right: a one-row grouped table split in
// two halves by a line, like Home's Settings | Theme pair (freeid.css .free-split). The footer stays under the pair.
//   signInButtons({ busy, wait, onSignIn, onCancel }) / codeButtons({ onVerify, onCancel })
//                                        pure: { rows: [{ label, cls, onClick }] (left to right), footer }
//   splitButtons({ rows, footer })       the group
export function signInButtons({ busy = false, wait = null, app = false, onSignIn = () => {}, onCancel = () => {} } = {}) {
  return { rows: [{ label: "Cancel", cls: "free-button", onClick: onCancel },
    { label: busy ? "Signing In…" : "Sign In", cls: "free-primary", onClick: onSignIn }],
  footer: wait ? freeWaitFooter(wait) : app ? APP_FOOTERS.password : FREE_PASSWORD_FOOTER };
}
export function codeButtons({ onVerify = () => {}, onCancel = () => {} } = {}) {
  return { rows: [{ label: "Cancel", cls: "free-button", onClick: onCancel }, { label: "Verify", cls: "free-primary", onClick: onVerify }],
    footer: null };
}
export function splitButtons({ rows, footer = null }) {
  const g = el("div", "group");
  const ul = el("ul", "table grouped free-split");
  for (const r of rows) {
    const li = el("li", `cell ${r.cls}`);
    const b = el("button", "cell-inner");
    b.type = "button";
    b.addEventListener("click", r.onClick);
    const text = el("span", "cell-text");
    text.append(el("span", "cell-label", r.label));
    b.append(text);
    li.append(b);
    ul.append(li);
  }
  g.append(ul);
  if (footer) g.append(el("p", "group-footer", footer));
  return g;
}

// B369: tapping Use a Free Apple ID brings the Sign In group to the top of the page, under the nav bar (the page's
// .page-body runs under the fixed #navbar), so both fields and the buttons are in view. TOP_GAP leaves the header room.
//   scrollTarget({ groupTop, scrollerTop, scrollTop, navBottom, max })   pure: the scrollTop that puts it there
export const TOP_GAP = 8;
export function scrollTarget({ groupTop, scrollerTop, scrollTop, navBottom = scrollerTop, max = Infinity, gap = TOP_GAP }) {
  const cover = Math.max(0, navBottom - scrollerTop);
  return Math.round(Math.max(0, Math.min(max, scrollTop + groupTop - scrollerTop - cover - gap)));
}
const KEYBOARD_MS = 1200; // how long after the tap a keyboard opening may still move the page

function targetFor(group, scroller, win, max = scroller.scrollHeight - scroller.clientHeight) {
  const nav = win.document?.getElementById?.("navbar");
  return scrollTarget({ groupTop: group.getBoundingClientRect().top, scrollerTop: scroller.getBoundingClientRect().top,
    scrollTop: scroller.scrollTop, navBottom: nav ? nav.getBoundingClientRect().bottom : scroller.getBoundingClientRect().top,
    max });
}
// The block sits near the end of the Signing page, so the page may end before the group reaches the top: while Sign In
// is open an empty .free-room at the very end of the scroller gives the missing height (where the keyboard opens on a
// phone); render() takes it away. The Signing page's own redraw replaces the scroller's children, room included.
function makeRoom(group, scroller, win) {
  scroller.querySelector(":scope > .free-room")?.remove();
  const short = targetFor(group, scroller, win, Infinity) - (scroller.scrollHeight - scroller.clientHeight);
  if (short <= 0) return;
  const room = el("div", "free-room");
  room.style.height = `${Math.ceil(short)}px`;
  room.setAttribute("aria-hidden", "true");
  scroller.append(room);
}
function dropRoom(box) {
  box.closest?.(".page-body, [data-scroller]")?.querySelector(":scope > .free-room")?.remove();
}

// A smooth slide of our own (nav/tabbar.js B57: scrollTo's smooth jumped on iOS 15 WebKit), TOP_MS with its ease-out;
// a touch on the page ends it; an instant jump when the viewer asked for less motion.
function slideTo(scroller, to, win) {
  const from = scroller.scrollTop;
  const raf = win.requestAnimationFrame;
  const reduce = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (Math.abs(to - from) < 1) return;
  if (reduce || !raf) { scroller.scrollTop = to; return; }
  let t0 = null, done = false;
  const stop = () => { done = true; scroller.removeEventListener("touchstart", stop); };
  scroller.addEventListener("touchstart", stop, { passive: true });
  const frame = (now) => {
    if (done) return;
    t0 ??= now;
    const p = Math.min(1, Math.max(0, (now - t0) / TOP_MS));
    scroller.scrollTop = Math.round(from + (to - from) * easeOut(p));
    if (p >= 1) stop(); else raf.call(win, frame);
  };
  raf.call(win, frame);
}

// B502a1c: slides the page to the Free Apple ID group, as far as the page goes; false while it isn't drawn.
export function showFreeGroup(doc = globalThis.document, win = globalThis) {
  const group = doc.querySelector(".free-route:not([hidden]) .group");
  const scroller = group?.closest(".page-body, [data-scroller]");
  if (!scroller) return false;
  slideTo(scroller, targetFor(group, scroller, win), win);
  return true;
}

function bringToTop(box, win = globalThis) {
  const group = box.querySelector?.(".group");
  const scroller = group?.closest?.(".page-body, [data-scroller]");
  if (!scroller) return;
  makeRoom(group, scroller, win);
  slideTo(scroller, targetFor(group, scroller, win), win);
  // The keyboard opening on the field's focus can scroll the page to the field on its own: put the group back once
  // the visible area has settled (visualViewport resize), within KEYBOARD_MS of the tap.
  const vv = win.visualViewport;
  if (!vv?.addEventListener) return;
  let timer = 0;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!group.isConnected) return;
      const to = targetFor(group, scroller, win);
      if (Math.abs(to - scroller.scrollTop) > 2) slideTo(scroller, to, win);
    }, 120);
  };
  vv.addEventListener("resize", settle);
  vv.addEventListener("scroll", settle);
  setTimeout(() => { vv.removeEventListener("resize", settle); vv.removeEventListener("scroll", settle); }, KEYBOARD_MS);
}

// F317: the route's hints in the iOS 6 hint style (AGENTS.md, Hints): each under the group it explains, one or two
// short sentences, never joined. Entry: under Use a Free Apple ID. Sign-in: the spare-ID advice under the Apple ID
// fields, the password note under Sign In (or, while Apple makes us wait, the wait in its place: the fix). Ready: the
// the weekly sign-in under Sign In Again / Refresh Profile.
export const FREE_ENTRY_FOOTER = "Signs up to 3 apps for 7 days at a time, no certificate needed. "
  + `They install from the ${NAME} app, not this website.`;
export const FREE_FIELDS_FOOTER = "Use a spare Apple ID if you have one: Apple can lock one that signs in from too many places.";
export const FREE_PASSWORD_FOOTER = `Your password is checked in this browser and never sent anywhere. ${NAME}'s server only passes messages to Apple.`;
export const freeWaitFooter = (wait) =>
  `Apple refused the last try: wait until ${wait.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`;
export const FREE_RENEW_FOOTER = "Sign in again for a new profile each week. The certificate is kept for its year.";
// The sideload app's own words where the website's name the website or the browser.
export const APP_FOOTERS = {
  entry: "Signs up to 3 apps for 7 days at a time, no certificate needed.",
  password: "Your password is checked on this iPhone and never sent anywhere.",
  renew: "Refresh the profile each week. The certificate is kept for its year.",
  inUse: "The certificate above comes from it. Importing another one replaces it.", // B790
  forget: "This removes the Free Apple ID's key and certificate from this iPhone, the one apps are signed with too. Apple keeps "
    + "the certificate (it isn't revoked); a new one can be made next time.",
};
export const FREE_DEVICE_LABEL = "This iPhone";

// F317: the ready page's rows, split by setup step: each step's summary from this session's setup under the row it
// made (This iPhone: device, Certificate Until: certificate, App ID: appId), never joined with ". ". Profile Until's
// detail already is the profile step's summary ("Good until …"), so it gets none. Team is a status row: no footer.
export function readySections(rows, steps = {}) {
  const by = Object.fromEntries(rows.map((r) => [r.label, r]));
  const say = (id) => (steps[id]?.summary ? `${steps[id].summary}.`.replace(/\.\.$/, ".") : null);
  const out = [{ header: "Free Apple ID", rows: [by.Team].filter(Boolean) }];
  if (steps.device?.summary) out.push({ rows: [{ label: FREE_DEVICE_LABEL, detail: "Registered" }], footer: say("device") });
  out.push({ rows: [by["Certificate Until"]].filter(Boolean), footer: say("certificate") });
  out.push({ rows: [by["App ID"]].filter(Boolean), footer: say("appId") });
  out.push({ rows: [by["Profile Until"]].filter(Boolean) });
  return out.filter((g) => g.rows.length);
}

// F479: the flow (Sign In, code, setup checklist, Ready) is a page of its own, Settings > Signing > Free Apple ID; the
// Signing page keeps only the entry row, a link that pushes it. settings.js repeats the two names (it loads this
// module lazily; free-apple-id.test.js checks they agree).
export const FREE_PAGE = "free-id";
export const FREE_PAGE_TITLE = "Free Apple ID";
export const freePageHref = () => format(settingsRoute(["signing", FREE_PAGE]));

// Every block on screen (the entry row on Signing, the flow on its page) shows the one `flow`, so a step finishing
// redraws them all, not only the block that started it.
const blocks = new Set();
const redrawBlocks = () => {
  for (const b of [...blocks]) {
    if (b.box.isConnected) b.seen = true;
    else if (b.seen) { blocks.delete(b); continue; } // left the page (not yet attached is not that)
    b.draw();
  }
};

// page: the flow's own page (settings.js drawFreePage); without it, the entry row.
// inUse (B790): the app's certificate is the Free Apple ID's (settings.js freeInUse).
export function freeRouteBlock({ alert, store, onChange = () => {}, native = null, page = false, signIn = false, hud = progressHUD, inUse = false } = {}) {
  const box = el("div", "free-route");
  box.hidden = true;
  const ask = async (opts) => (alert ?? (await import("../nav/alert.js")).showAlert)(opts);
  const ctx = { ask, store, onChange, native, page, signIn, hud, inUse }; // B735: signIn: on a sheet, whose bar has Cancel
  const draw = () => render(box, ctx);
  blocks.add({ box, draw });
  ctx.redraw = redrawBlocks;
  if (page) {
    // as the row's tap did before: a saved Free Apple ID opens on Ready, unless a sign-in is going on
    if (loadFreeIdentity(store) && !flow.session) flow.view = "ready";
    // B735: the sheet asks for a sign-in, saved Free Apple ID or not; a code or setup under way goes on
    if (signIn && !flow.running && flow.view !== "code") flow.view = "signin";
    box.hidden = false;
    if (!native?.call && resumeKept(ctx)) return box;
    draw();
    return box;
  }
  // the app needs no relay: it asks Apple itself (nativeTransport)
  if (native?.call) { box.hidden = false; draw(); }
  else relayAvailable().then((on) => { if (on) { box.hidden = false; if (!resumeKept(ctx)) draw(); } });
  return box;
}

function render(box, ctx) {
  style();
  const { store } = ctx;
  const saved = loadFreeIdentity(store);
  const parts = [];
  if (!ctx.page) {
    // B790: in the app a saved record says nothing about the certificate in use; only that one is In Use
    const has = ctx.native ? (ctx.inUse ? "In Use" : null) : saved ? "Set Up" : null;
    // F460: the app sends the user here after a computer install, so Finish Setup shows without opening the page
    const finish = ctx.native || !saved ? null : finishSetupSection(store);
    if (finish) parts.push(grouped([finish]));
    parts.push(grouped([{ header: "Free Apple ID",
      rows: [{ label: "Use a Free Apple ID", detail: has, href: freePageHref(), chevron: true }],
      footer: ctx.native ? (ctx.inUse ? APP_FOOTERS.inUse : APP_FOOTERS.entry) : FREE_ENTRY_FOOTER }]));
  } else if (flow.view === "signin") parts.push(...signInView(ctx));
  else if (flow.view === "code") parts.push(...codeView(ctx));
  else if (flow.view === "setup") parts.push(...setupView(ctx));
  else if (flow.view === "devmode") parts.push(...devModeView(ctx));
  else parts.push(...readyView(ctx, saved));
  box.replaceChildren(...parts);
}

// ---- sign in ----
function waitingUntil(store) {
  const t = Number(readJson(store, WAIT_KEY));
  return t > Date.now() ? new Date(t) : null;
}

function signInView(ctx) {
  const email = field({ type: "email", placeholder: "Apple ID", value: flow.email, label: "Apple ID" });
  const pw = field({ type: "password", placeholder: "Password", label: "Password" });
  const go = () => signIn(ctx, email.input, pw.input);
  pw.input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  const wait = waitingUntil(ctx.store);
  const fields = table("Sign In With a Free Apple ID", email.li, pw.li);
  fields.append(el("p", "group-footer", FREE_FIELDS_FOOTER));
  const buttons = signInButtons({ busy: flow.busy, wait, app: Boolean(ctx.native), onSignIn: go, onCancel: () => back() });
  if (ctx.signIn) buttons.rows = buttons.rows.filter((r) => r.label !== "Cancel"); // B735
  const out = [fields, ...(ctx.native ? [] : [hostSwitch(ctx, email.input)]), splitButtons(buttons)];
  // B369: no scroll of the focus's own (the group is at the top of its page)
  queueMicrotask(() => (flow.email ? pw.input : email.input).focus?.({ preventScroll: true }));
  return out;
}

// F518: the website's host choice: off signs Lite itself, on signs LiveContainer and opens Lite through it.
function hostSwitch(ctx, emailInput) {
  const on = hostNow(ctx) === HOSTS.livecontainer;
  const sw = createSwitch({ label: HOST_LABEL, checked: on, onToggle: (v) => { flow.email = emailInput.value; flow.host = v ? HOSTS.livecontainer : HOSTS.own; ctx.redraw(); } });
  const g = grouped([{ header: HOST_HEADER, rows: [{ label: HOST_LABEL }], footer: on ? HOST_FOOTER_ON : HOST_FOOTER_OFF }]);
  g.querySelector(".cell-inner")?.append(sw);
  return g;
}

async function signIn(ctx, emailInput, pwInput) {
  if (flow.busy) return;
  const email = emailInput.value.trim(), password = pwInput.value;
  if (!email || !password) return;
  const wait = waitingUntil(ctx.store);
  if (wait) {
    await ctx.ask({ title: "Please Wait", message: `Apple refused the last sign-in. Try again after ${wait.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: retrying sooner can lock the Apple ID.` });
    return;
  }
  flow.email = email;
  flow.busy = true;
  ctx.redraw();
  try {
    const transport = ctx.native ? nativeTransport(ctx.native) : relayTransport();
    const anisette = anisetteV3({ transport, storage: anisetteStore(ctx.store), wsUrl: ctx.native ? directWsUrl : relayWsUrl });
    flow.session = new AppleIdSession({ transport, anisette });
    flow.transport = transport;
    flow.anisette = anisette;
    const r = await flow.session.login(email, password);
    await afterLogin(ctx, r);
  } catch (e) {
    await failed(ctx, e);
  } finally {
    flow.busy = false;
  }
}

async function failed(ctx, e) {
  const f = signInFailure(e);
  if (f.waitUntil) writeJson(ctx.store, WAIT_KEY, Date.parse(f.waitUntil));
  if (!f.stayOnCode) flow.view = "signin";
  flow.busy = false;
  ctx.redraw();
  const buttons = f.link ? ["OK", "iforgot.apple.com"] : ["OK"];
  await ctx.ask({ title: f.alert.title, message: f.alert.message, buttons, cancel: 0,
    onTap: (i) => { if (i === 1 && f.link) globalThis.open?.(f.link, "_blank", "noopener"); } });
  if (f.clearPassword) {
    const pw = document.querySelector?.(".free-route input[type=password]");
    if (pw) { pw.value = ""; pw.focus(); }
  }
}

async function afterLogin(ctx, r) {
  if (r.step === "device") {
    await flow.session.requestDeviceCode();
    flow.sms = null;
    flow.view = "code";
    return ctx.redraw();
  }
  if (r.step === "sms") {
    const phones = await flow.session.trustedPhones();
    if (!phones.length) throw Object.assign(new Error("Apple listed no trusted phone number for the code."), { step: "2FA" });
    flow.sms = phones[0];
    await flow.session.requestSmsCode(flow.sms.id);
    flow.view = "code";
    return ctx.redraw();
  }
  if (r.step !== "done") throw Object.assign(new Error(`Apple wants another step first (${r.au}). Sign in at appleid.apple.com, then try again.`), { step: "sign-in" });
  const { token, expiry, duration } = await flow.session.appToken();
  flow.auth = { token, adsid: flow.session.adsid, expiry }; // B473: kept while on the Find UDID detour
  flow.portal = new DevPortal({ transport: flow.transport, anisette: flow.anisette, token, adsid: flow.session.adsid });
  const team = pickTeam(await flow.portal.listTeams());
  if (!team) throw Object.assign(new Error("Apple listed no developer team for this Apple ID."), { step: "listTeams" });
  flow.team = team;
  // F614: the app keeps the sign-in (not the password) for later launches
  if (ctx.native) await saveSession(ctx.native, { token, adsid: flow.session.adsid, team, expiry, duration });
  flow.session.forget();
  await setup(ctx);
}

function codeView(ctx) {
  const code = field({ type: "tel", placeholder: "Verification Code", label: "Verification Code", cls: "free-code" });
  const go = async () => {
    if (flow.busy || !code.input.value.trim()) return;
    flow.busy = true;
    try {
      const r = flow.sms ? await flow.session.verifySmsCode(flow.sms.id, code.input.value) : await flow.session.verifyDeviceCode(code.input.value);
      await afterLogin(ctx, r);
    } catch (e) { await failed(ctx, e); } finally { flow.busy = false; }
  };
  code.input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  queueMicrotask(() => code.input.focus?.());
  // F317: the hint under the field it explains, not a footer-only group after Verify
  // F481: one page with Sign In: the Apple ID and password stay (locked), the code row slides in under them
  const email = field({ type: "email", value: flow.email, label: "Apple ID" });
  const pw = field({ type: "password", value: "••••••••", label: "Password" });
  for (const f of [email, pw]) { f.input.disabled = true; f.li.classList.add("is-locked"); }
  code.li.classList.add("free-code-in");
  const fields = table("Sign In With a Free Apple ID", email.li, pw.li, code.li);
  fields.append(el("p", "group-footer", flow.sms ? `Enter the code Apple texted to ${flow.sms.number}.` : "Enter the code shown on your other Apple devices."));
  return [fields, splitButtons(codeButtons({ onVerify: go,
    onCancel: () => { flow.view = "signin"; flow.session = null; ctx.redraw(); } }))];
}

// ---- setup ----
async function askRevoke(ctx, certs) {
  if (!certs.length) return null;
  const label = (c) => `${c.machineName || c.name || "Certificate"}${c.expirationDate ? ` (until ${new Date(c.expirationDate).toISOString().slice(0, 10)})` : ""}`;
  const buttons = ["Cancel", ...certs.map((c) => `Revoke ${label(c)}`)];
  const colors = Object.fromEntries(certs.map((c, i) => [i + 1, "red"]));
  const others = certs.some(otherTool);
  const { index } = await ctx.ask({ title: "Certificate Limit",
    message: "Apple won't make another development certificate for this Apple ID until one is revoked. Revoking one stops "
      + `every app signed with it until it's signed again${others ? ", including the apps SideStore or another tool signed" : ""}.`,
    buttons, cancel: 0, stacked: true, colors });
  return index > 0 ? certs[index - 1].serialNumber : null;
}

async function setup(ctx) {
  if (flow.running) return;
  flow.running = true;
  flow.view = "setup";
  flow.steps = {};
  flow.phone = ctx.native ? null : storedUdid();
  ctx.redraw();
  const saved = loadFreeIdentity(ctx.store);
  try {
    await runSetupOnce(ctx, saved);
  } finally {
    flow.running = false;
  }
}

// B473: back from the detour to Find This iPhone's UDID after a reload: the kept session signs in again and setup goes
// on (or stops at Register This iPhone again, with the Find row, when the UDID still isn't here). False: nothing kept.
function resumeKept(ctx) {
  if (ctx.native || flow.portal) return false;
  const s = keptFreeSession(ctx.store);
  if (!s) return false;
  flow.transport = relayTransport();
  flow.anisette = anisetteV3({ transport: flow.transport, storage: anisetteStore(ctx.store), wsUrl: relayWsUrl });
  flow.portal = new DevPortal({ transport: flow.transport, anisette: flow.anisette, token: s.token, adsid: s.adsid });
  flow.auth = { token: s.token, adsid: s.adsid, expiry: s.until };
  flow.team = s.team;
  flow.email = s.email || flow.email;
  setup(ctx);
  if (!ctx.page) go(freePageHref()); // back from the detour: the checklist goes on in its page
  return true;
}

// F516: the website's page can sign LiveContainer as Lite's host (?host=livecontainer); the app signs Lite itself.
export function pageHost(ctx, search = globalThis.location?.search ?? "") {
  return ctx?.native ? "own" : hostOf(new URLSearchParams(search).get("host"));
}
// F518: the host the setup signs: the switch's choice (website only), else the link's.
const hostNow = (ctx) => (ctx?.native ? HOSTS.own : hostOf(flow.host ?? pageHost(ctx)));

async function runSetupOnce(ctx, saved) {
  try {
    if (ctx.native) flow.phone = await nativePhone(ctx.native);
    const r = await runSetup({ portal: flow.portal, teamId: flow.team.teamId, phone: flow.phone, saved, bundleId: hostBundleId(hostNow(ctx), BUNDLE_ID), appName: hostNow(ctx) === "livecontainer" ? "LiveContainer" : NAME, app: !!ctx.native,
      onStep: (s) => { flow.steps[s.id] = s; ctx.redraw(); }, askRevoke: (certs) => askRevoke(ctx, certs) });
    saveFreeIdentity({ ...r.identity, teamName: flow.team.name ?? null, profile: r.profile.data, appId: r.appId }, ctx.store);
    resetComputerInstall(); // F436: signed with the profile before this one
    ctx.appIds = null; // F463d: asked again, as setup may have made one
    dropFreeSession(ctx.store); // B473
    flow.view = "ready";
    if (ctx.native) await keepInApp(ctx, loadFreeIdentity(ctx.store));
    ctx.redraw();
    ctx.onChange();
    // F458: the installed apps get the new profile; only an old certificate's or a lapsed App ID's are signed again
    if (ctx.native && flow.kept) {
      await refreshApps({ native: ctx.native, portal: flow.portal, teamId: flow.team.teamId, appIds: r.appIds, appId: r.appId,
        hud: ctx.hud, alert: ctx.ask, busy: async () => (await import("./queue.js")).appQueueRunning() });
      ctx.onChange();
    }
  } catch (e) {
    if (e?.kind === "no-udid" && !ctx.native) {
      // B473: the row under the checklist offers Find This iPhone's UDID (udidDetour); keep the sign-in across it
      if (!keptFreeSession(ctx.store)) keepFreeSession({ ...flow.auth, team: flow.team, email: flow.email }, ctx.store);
      ctx.redraw();
      return;
    }
    if (e?.kind === "session") { dropFreeSession(ctx.store); endFreeSession(ctx.native); } // F614: the Keychain's too
    const a = e?.native ? { title: "iPhone Not Known", message: e.message } : setupError(e);
    const agreement = e?.kind === "agreement";
    await ctx.ask({ title: a.title, message: a.message, buttons: agreement ? ["OK", "Open developer.apple.com"] : ["OK"], cancel: 0,
      onTap: (i) => { if (i === 1 && agreement) globalThis.open?.(AGREEMENT_URL, "_blank", "noopener"); } });
    if (e?.kind === "session") { flow.view = "signin"; flow.session = null; ctx.redraw(); }
  }
}

// The app's Ready: the certificate and profile go into the Keychain as the signing identity (signing.import, as Select
// All Files does), so Install and re-sign use them; every Refresh Profile puts the new profile in the same way.
export function importParams(id) {
  return { p12: b64encode(id.p12), profile: b64encode(id.profile), password: id.password ?? "" };
}
async function keepInApp(ctx, id) {
  flow.kept = null;
  if (!id?.profile) return false;
  try {
    await ctx.native.call("signing.import", importParams(id));
    flow.kept = true;
    return true;
  } catch (e) {
    flow.kept = false;
    await ctx.ask({ title: "Not Kept", message: `The certificate couldn't go into this iPhone's Keychain: ${e?.message ?? e}`, buttons: ["OK"], cancel: 0 });
    return false;
  }
}

// Forget in the app: the Keychain's identity goes too, only when it is this Free Apple ID's certificate (one the user
// imported since stays).
export const sameSerial = (a, b) => {
  const n = (s) => String(s ?? "").replace(/[^0-9a-f]/gi, "").replace(/^0+/, "").toUpperCase();
  return Boolean(n(a)) && n(a) === n(b);
};
async function forgetInApp(native, saved) {
  try {
    const st = await native.call("signing.status", {});
    if (sameSerial(st?.identity?.serial, saved?.serial)) await native.call("signing.remove", {});
  } catch { /* nothing kept, or the signer didn't answer: the Certificate group still has Remove */ }
  flow.kept = null;
}

// B608: setup has stopped short: a row failed, or it threw before any row did (success leaves this view for Ready), so
// Try Again and Sign Out show instead of a checklist that never changes.
export const setupStopped = (steps = {}, running = false) =>
  Object.values(steps).some((s) => s.state === "failed") || !running;

function setupView(ctx) {
  const ol = el("ol", "free-checklist table grouped");
  for (const row of checklist(flow.steps)) {
    const li = el("li", `cell free-step is-${row.state}`);
    const inner = el("div", "cell-inner");
    const text = el("span", "cell-text");
    text.append(el("span", "cell-label", row.title));
    if (row.summary) text.append(el("span", "cell-subtitle", row.summary));
    inner.append(el("span", "free-mark"), text);
    li.append(inner);
    ol.append(li);
  }
  const g = el("div", "group");
  g.append(el("h2", "group-header", `Setting Up${flow.team?.name ? ` ${flow.team.name}` : ""}`), ol);
  if (!setupStopped(flow.steps, flow.running)) return [g];
  // B473: Register This iPhone stopped for want of the UDID: offer Find This iPhone's UDID, and go on once it's here
  const udid = ctx.native ? null : storedUdid()?.udid ?? null;
  if (!ctx.native && !flow.running && udid && flow.steps.device?.state === "failed" && !flow.phone?.udid) {
    queueMicrotask(() => setup(ctx));
    return [g];
  }
  const pending = !ctx.native && Boolean(udidPending());
  if (pending) watchUdid(() => ctx.redraw());
  const detour = udidDetour(flow.steps, { udid: flow.phone?.udid ?? null, native: Boolean(ctx.native), pending, can: canFindUdid(),
    href: format(settingsRoute(["signing", UDID_PAGE])) });
  return [g, ...(detour ? [grouped([detour])] : []),
    button("Try Again", () => setup(ctx), "free-primary"), button("Sign Out", () => signOut(ctx))];
}

// ---- ready ----
function download(bytes, name, type = "application/zip") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function signOut(ctx) {
  flow.session = null; flow.portal = null; flow.team = null; flow.steps = {}; flow.auth = null; flow.host = undefined; // F518
  ctx.appIds = null; // F463d
  dropFreeSession(ctx.store); // B473
  forgetSession(ctx.native); // F614: Sign Out and Forget
  flow.view = "signin";
  ctx.redraw();
}

function readyView(ctx, saved) {
  if (!saved) { flow.view = "signin"; return signInView(ctx); }
  let prof = null;
  try { prof = saved.profile ? parseProfile(saved.profile) : null; } catch { /* shown as unknown */ }
  if (!ctx.native) flow.host ??= hostOfAppId(saved.appId); // F518: Refresh Profile keeps the host it was set up for
  const day = (d) => (d ? d.toISOString().slice(0, 10) : "?");
  const exp = freeExpiry(prof?.expires);
  const rows = [
    { label: "Team", detail: saved.teamName || saved.teamId },
    { label: "Certificate Until", detail: day(saved.expires) },
    { label: "App ID", subtitle: saved.appId || "?" },
    { label: "Profile Until", detail: exp.state === "expired" ? "Expired" : day(prof?.expires) },
  ];
  const setupDone = checklist(flow.steps).every((s) => s.state === "done");
  const renew = () => (flow.portal ? setup(ctx) : signOut(ctx));
  const renewLabel = flow.portal ? "Refresh Profile" : "Sign In Again";
  // F481: the next step, open with its one button; the technical rows wait under Details
  const body = [];
  if (ctx.native) {
    // the app keeps it as its signing identity (keepInApp); a failed import gets its button back
    if (flow.kept === false) {
      body.push(button("Use for Signing", async () => { if (await keepInApp(ctx, saved)) { ctx.redraw(); ctx.onChange(); } }, "free-primary",
        "Puts the certificate and profile into this iPhone's Keychain, for signing apps here."));
    }
  } else {
    body.push(computerInstallBlock({ id: saved, record: freeRecord(saved), // B474: the app takes it (adoptBundledFreeId)
      expired: !prof || exp.state === "expired", ask: ctx.ask, save: download, store: ctx.store, host: hostOfAppId(saved.appId), // F436, F518
      ensure: () => ensureCertificate({ session: freeSession(), saved, listed: savedCertListed, redo: () => setup(ctx), // B537
        load: () => loadFreeIdentity(ctx.store), toRecord: freeRecord }),
      fix: { label: renewLabel, onClick: renew } }));
  }
  // F254i: the Developer Mode + Trust steps, a page of their own (the list's later steps open it)
  const steps = nextSteps({ native: Boolean(ctx.native), installed: freeInstalled(ctx.store), signedIn: Boolean(flow.portal) }); // B690
  const out = [...nextStepsGroups({ steps, body, native: Boolean(ctx.native), onSignIn: renew,
    onDevMode: () => { flow.view = "devmode"; ctx.redraw(); }, details: flow.details,
    onDetails: () => { flow.details = !flow.details; ctx.redraw(); } })];
  // an expired profile's fix stays on the page itself (the website's computer install block carries its own)
  if (ctx.native && (!prof || exp.state === "expired") && !flow.details) {
    out.push(button(renewLabel, renew, "free-primary", APP_FOOTERS.renew));
  }
  if (flow.details) {
    const det = []; // F481: the Details groups arrive in one box that fades and slides in (transform and opacity only)
    det.push(grouped(readySections(rows, setupDone ? flow.steps : {})));
    // F463d: the account's App IDs, asked once per page; apps deleted from the phone are forgotten then too
    if (!ctx.appIds) {
      ctx.appIds = appIdsGroup({ session: freeSession(), onSignedOut: () => { endFreeSession(); ctx.redraw(); } });
      if (ctx.native) forgetDeletedApps({ native: ctx.native }).then((gone) => { if (gone.length) ctx.onChange(); });
    }
    det.push(ctx.appIds);
    if (!steps.some((s) => s.state === "current")) det.push(...body); // every step done: the code and Save the IPA stay reachable
    det.push(button(renewLabel, renew, "", ctx.native ? APP_FOOTERS.renew : FREE_RENEW_FOOTER));
    det.push(forgetButton(ctx, saved));
    const box = el("div", "free-details-in");
    box.append(...det);
    out.push(box);
  }
  out.push(button("Done", () => back()));
  return out;
}

function forgetButton(ctx, saved) {
  return button("Forget Free Apple ID", async () => {
    const { index } = await ctx.ask({ title: "Forget Free Apple ID?",
      message: ctx.native ? APP_FOOTERS.forget : "This removes the certificate and key from this browser. Apple keeps the certificate (it isn't revoked); a new one "
        + "can be made next time.", buttons: ["Cancel", "Forget"], cancel: 0, colors: { 1: "red" } });
    if (index !== 1) return;
    if (ctx.native) await forgetInApp(ctx.native, saved);
    forgetFreeIdentity(ctx.store);
    resetComputerInstall(); // F436: the signed IPA holds the identity
    signOut(ctx);
    back();
    ctx.onChange();
  }, "free-danger");
}

// The stylesheet, once (the checklist's spinner and ticks), from this module's own folder.
function style() { loadStyle("freeid.css"); }

// ---- F254i: Developer Mode and Trust, step by step ----
// The Ready page's waiting steps (Turn on Developer Mode, Trust the developer; free-next.js) open this page; they tick once an app on this route installed fine
// (markFreeInstalled: the app's install route calls it, or the page's own "An App Installed Fine"). Each step has a
// picture of the Settings screen it means, redrawn here in today's iOS Settings look (not an iOS 6 screen: the user's
// iPhone shows today's; F75) and following the page's light or dark theme. No Apple artwork, no copied images.
//
//   devModeSteps({ email })              pure: [{ id, title, text, optional, shot }] in order; shot is the picture's
//                                        spec { back, title, groups: [{ header, rows: [{ label, detail, on, mark }],
//                                        footer }], alert: { title, message, buttons, bold } }
//   freeInstalled(store) / markFreeInstalled(store, on = true)
export const INSTALLED_KEY = KEYS.freeidInstalled;
export const freeInstalled = (store) => readJson(store, INSTALLED_KEY) === true;
export const markFreeInstalled = (store, on = true) => writeJson(store, INSTALLED_KEY, on ? true : null);

export function devModeSteps({ email = "" } = {}) {
  const cert = `Apple Development: ${email || "you@example.com"}`;
  const privacy = (devMode) => ({ back: "Settings", title: "Privacy & Security",
    groups: [{ header: "Security", rows: [{ label: "Developer Mode", detail: devMode, mark: true }, { label: "Lockdown Mode", detail: "Off" }] }] });
  return [
    { id: "turn-on", title: "Turn On Developer Mode",
      text: "Open Settings > Privacy & Security, scroll to the bottom and tap Developer Mode, then turn it on. Developer Mode "
        + "only shows up there once an app signed with a free Apple ID is on the iPhone: if it isn't there yet, install the "
        + `app with the ${NAME} app first, then come back.`,
      shot: privacy("Off") },
    { id: "restart", title: "Restart the iPhone",
      text: "iOS asks to restart before Developer Mode turns on. Tap Restart.",
      shot: { back: "Privacy & Security", title: "Developer Mode",
        groups: [{ rows: [{ label: "Developer Mode", on: true }],
          footer: "Developer Mode lets apps signed for development run on this iPhone." }],
        alert: { title: "Turn On Developer Mode?", message: "Restarting is needed to turn on Developer Mode.", buttons: ["Cancel", "Restart"], bold: 1 } } },
    { id: "confirm", title: "Confirm After the Restart",
      text: "Unlock the iPhone after it restarts. iOS asks once more: tap Turn On and enter your passcode.",
      shot: { ...privacy("On"),
        alert: { title: "Turn On Developer Mode?", message: "This lowers the iPhone's security for apps signed for development.", buttons: ["Cancel", "Turn On"], bold: 1 } } },
    { id: "delay", title: "If iOS Asks to Wait", optional: true,
      text: "With Stolen Device Protection on and the iPhone away from a familiar place like home or work, iOS asks for Face ID, "
        + "then starts an hour's Security Delay before Developer Mode can be turned on. Wait for it to end and turn it on "
        + "again, or do it at home.",
      shot: { back: "Privacy & Security", title: "Developer Mode",
        groups: [{ header: "Security Delay in Progress", rows: [{ label: "Try again in", detail: "59 min" }],
          footer: "Stolen Device Protection asks for an hour's wait before this setting changes away from familiar places." }] } },
    { id: "trust", title: "Trust the Developer",
      text: "After the first install, the app won't open until you trust its developer: open Settings > General > VPN & Device "
        + `Management, tap ${cert} under Developer App, then Trust. The iPhone needs the internet for this.`,
      shot: { back: "General", title: "VPN & Device Management",
        groups: [{ header: "Developer App", rows: [{ label: cert, mark: true }] }] } },
  ];
}

// One picture: a phone screen with a nav bar, grouped rows and maybe an alert over it, drawn as elements (crisp at any
// scale, themed by freeid.css's .dm-* rules). Read as one image by screen readers: the step's text says the same.
export function devModeShot(spec) {
  const fig = el("figure", "dm-shot");
  fig.setAttribute("role", "img");
  fig.setAttribute("aria-label", `Settings: ${spec.title}`);
  const screen = el("div", "dm-screen");
  const nav = el("div", "dm-nav");
  nav.append(el("span", "dm-back", spec.back), el("span", "dm-title", spec.title));
  screen.append(nav);
  for (const g of spec.groups ?? []) {
    if (g.header) screen.append(el("div", "dm-header", g.header));
    const box = el("div", "dm-group");
    for (const r of g.rows) {
      const row = el("div", `dm-row${r.mark ? " is-marked" : ""}`);
      row.append(el("span", "dm-label", r.label));
      if (r.on !== undefined) row.append(el("span", `dm-switch${r.on ? " is-on" : ""}`));
      else {
        if (r.detail) row.append(el("span", "dm-detail", r.detail));
        if (r.mark || r.detail) row.append(el("span", "dm-chevron"));
      }
      box.append(row);
    }
    screen.append(box);
    if (g.footer) screen.append(el("div", "dm-footer", g.footer));
  }
  if (spec.alert) {
    const dim = el("div", "dm-dim");
    const a = el("div", "dm-alert");
    a.append(el("div", "dm-alert-title", spec.alert.title), el("div", "dm-alert-text", spec.alert.message));
    const bs = el("div", "dm-alert-buttons");
    spec.alert.buttons.forEach((b, i) => bs.append(el("span", `dm-alert-button${i === spec.alert.bold ? " is-bold" : ""}`, b)));
    a.append(bs);
    dim.append(a);
    screen.append(dim);
  }
  fig.append(screen);
  return fig;
}

// F633: in the app, the Trust step gets Open Settings (the floating guide, core/devguide.js) once the shell says it
// can show the window; on the website and where it can't, the written step stays alone.
export async function addTrustGuide(body, native, email, { make = button } = {}) {
  if (!(await guideSupported(native))) return false;
  body.append(make(OPEN_SETTINGS, () => openGuide(native, trustGuide(email)), "free-primary"));
  return true;
}

function devModeView(ctx) {
  const page = el("div", "walkthrough free-devmode");
  page.append(el("p", "group-footer walk-intro", "Apps signed with a free Apple ID need Developer Mode on the iPhone (iOS 16 "
    + "and later) and a one-time Trust. Do these on the iPhone the apps are for."));
  const list = el("ol", "walk-steps");
  devModeSteps({ email: flow.email }).forEach((s, i) => {
    const li = el("li", `walk-step is-current${s.optional ? " is-optional" : ""}`);
    li.dataset.step = s.id;
    const head = el("div", "walk-head free-devmode-head");
    head.append(el("span", "walk-badge", String(i + 1)), el("span", "walk-title", s.title));
    const body = el("div", "walk-body");
    body.append(el("p", "walk-text", s.text), devModeShot(s.shot));
    if (s.id === "trust") addTrustGuide(body, ctx.native, flow.email); // F633
    li.append(head, body);
    list.append(li);
  });
  page.append(list);
  const back = () => { flow.view = "ready"; ctx.redraw(); };
  return [page,
    button("An App Installed Fine", () => { markFreeInstalled(ctx.store); back(); }, "free-primary",
      "Once an app on this route opens fine, these steps are done for good: this page stops showing."),
    button("Back", back)];
}
