// Signing's identity (Settings > Signing's picks), the website's Bring My Certificate switch and the Signing Server.
import { browserSigning, localSigning, sleep } from "./common.js";
import { readyStatus, statusReady } from "./device.js";
import { confirmSoon, needsConfirm } from "./password.js";
import { KEYS } from "../core/storagekeys.js";
import { idbRunner } from "../core/cache.js";
import { defaultServer, getServer, setServer } from "./common.js";
export { defaultServer, getServer, setServer };

// The picks wait in memory only, until signing.import puts them into the Keychain; then only their names stay (the
// .p12 itself never goes to the web view's storage). F93: the website keeps them in IndexedDB (this browser only:
// they never leave it but inside iFizBox's own IPA with Bring My Certificate), as it did before F89.
let staged = null;
// F121: the website's identity as last read from or written to IndexedDB, for Install's tap to use without waiting
// (identityNow); warmed when this module loads on the website.
let known = null;
export const identityNow = () => known;
// F647: loaded on the first save, not at startup (module-graph.test.js); not awaited, the save is done
export const askToKeep = () => { import("./keep-storage.js").then((m) => m.askToKeep()).catch(() => {}); };
const DB = "ifizbox-signing", STORE = "identity", KEY = "current", BRING_KEY = KEYS.bringCertificate;

function openDb() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error("This browser can't keep files (no IndexedDB).")); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB failed"));
  });
}

export const IDENTITY_STORE_FAILED = "Could not use the saved certificate. Try again.";

// A connection for each transaction, closed after it; one the browser ends is retried (core/cache.js idbRunner).
async function tx(mode, fn) {
  const db = idbRunner(await openDb(), openDb, IDENTITY_STORE_FAILED);
  try { return await db.run(STORE, mode, fn); } finally { db.close(); }
}

export async function loadIdentity() {
  if (browserSigning()) { try { return (known = (await tx("readonly", (st) => st.get(KEY))) ?? null); } catch { return null; } }
  return staged ? { ...staged } : null;
}

export async function saveIdentity(patch) {
  if (browserSigning()) {
    // A failed read must not become an empty identity: writing the patch alone would replace the saved certificate.
    const stored = (await tx("readonly", (st) => st.get(KEY))) ?? null;
    const next = { ...(stored ?? {}), ...patch, savedAt: Date.now() };
    await tx("readwrite", (st) => st.put(next, KEY));
    known = next;
    if (next.p12) askToKeep(); // F647
    if (needsConfirm(next)) confirmSoon(); // F260
    return next;
  }
  staged = { ...(staged ?? {}), ...patch, savedAt: Date.now() };
  return { ...staged };
}

export async function clearIdentity() {
  if (browserSigning()) { known = null; await tx("readwrite", (st) => st.delete(KEY)); return; }
  staged = null;
}

export async function signingReady({ native, wait = sleep } = {}) {
  if (browserSigning()) {
    // F121: from memory when it's there, so Install iFizBox App's tap reaches iOS's prompt without a wait in between
    const id = known ?? (await loadIdentity());
    return Boolean(id?.p12 && id?.profile && id.passwordOk !== false);
  }
  if (!localSigning()) return false;
  return statusReady(await readyStatus(native, wait));
}

// F93 (F75's switch, back): on unless the user turned it off.
export function getBring() {
  try { return localStorage.getItem(BRING_KEY) !== "off"; } catch { return true; }
}
export function setBring(on) {
  try {
    if (on) localStorage.removeItem(BRING_KEY);
    else localStorage.setItem(BRING_KEY, "off");
  } catch { /* private mode: this session only */ }
}

export async function serverStatus(server = getServer()) {
  const r = await fetch(`${server}/sign/status`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${new URL(server).host} answered HTTP ${r.status}.`);
  return r.json();
}
