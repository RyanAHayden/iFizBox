// IndexedDB cache for parsed repo indexes, so a cold start shows the last known packages without a fetch or a
// parse. One record per key (use the index file's URL), with the validators to revalidate it later:
// {key, value, etag, lastModified, savedAt}. The IDBFactory is passed in so node tests can hand it a fake.
// Also idbRunner, the transactions the other IndexedDB stores share (here, not a module of its own: startup's
// module count is capped, module-graph.test.js).
import { nativeBridge } from "../native.js";

const STORE = "indexes";
export const INDEX_CACHE_FAILED = "Could not use the saved package list. Try refreshing again.";

export function openIndexCache({ indexedDB: idb = globalThis.indexedDB, name = "ifizbox-index" } = {}) {
  if (!idb) return Promise.reject(new Error("IndexedDB is not available"));
  const connect = () => new Promise((resolve, reject) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  return connect().then((db) => wrap(idbRunner(db, connect, INDEX_CACHE_FAILED)));
}

function wrap(db) {
  const run = (mode, f) => db.run(STORE, mode, f);
  return {
    // The whole record, or undefined.
    get: (key) => run("readonly", (s) => s.get(key)),
    put: (key, value, { etag = null, lastModified = null } = {}) =>
      run("readwrite", (s) => s.put({ key, value, etag, lastModified, savedAt: Date.now() })).then(() => undefined),
    delete: (key) => run("readwrite", (s) => s.delete(key)).then(() => undefined),
    keys: () => run("readonly", (s) => s.getAllKeys()),
    clear: () => run("readwrite", (s) => s.clear()).then(() => undefined),
    close: () => db.close(),
  };
}

// The waits (ms) before each further try on a connection that ended: just back from the background WebKit's database
// server can stay gone for more than one immediate try (B745).
export const RETRY_WAITS = [0, 150, 600];
const sleep = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : null);
const logFailed = (what, n, e) => console.warn(`IndexedDB ${what} (try ${n + 1}): ${e ? `${e.name}: ${e.message}` : "no error given"}`);

// `open()` tried again after each of RETRY_WAITS; the last failure reads as `failed` (its cause kept). A SecurityError
// (no storage here at all) is passed on at once.
export async function openRetrying(open, what, failed) {
  for (let n = 0; ; n++) {
    try { return await open(); } catch (e) {
      if (e?.name === "SecurityError") throw e;
      logFailed(`${what}: open failed`, n, e);
      if (n >= RETRY_WAITS.length) throw new Error(failed, { cause: e });
      await sleep(RETRY_WAITS[n]);
    }
  }
}

// A failed open that means there is no storage here at all (`idb`: the factory asked), not one that only failed for
// now. InvalidStateError is how some browsers' private mode refuses; in the app it is a database closing, never that.
export const noStorage = (e, idb = globalThis.indexedDB) => !idb || e?.name === "SecurityError"
  || (e?.cause?.name === "InvalidStateError" && !nativeBridge());

// B827: one open shared by every call, and forgotten when it fails so the next call opens again: a kept rejection
// left a list empty for the whole session. Where there is no storage at all the answer is final and kept.
export function sharedOpen(open, idb = globalThis.indexedDB) {
  let opened = null;
  return () => (opened ??= open().catch((e) => {
    if (!noStorage(e, idb)) opened = null;
    throw e;
  }));
}

// Transactions on an IndexedDB connection the browser may end under us. An abort with no error means exactly that
// (the app went to the background, or another open asked for a version change), not a fault in the data: reopen and
// try again after each of RETRY_WAITS, and if every try fails say `failed`, a plain sentence. Real errors are passed
// on as they are. `first`: the open IDBDatabase; `reopen`: () => Promise of another.
export function idbRunner(first, reopen, failed) {
  let db = null;
  let opening = null;
  let closed = false;
  const watch = (d) => {
    d.onclose = () => { if (db === d) db = null; };
    d.onversionchange = () => { if (db === d) db = null; d.close(); };
    return (db = d);
  };
  watch(first);
  // Calls that find the connection gone share one reopen. A reopen that lands after close() is closed at once.
  const connection = () => db ?? (opening ??= reopen().then((d) => { watch(d); if (closed) d.close(); return d; })
    .finally(() => { opening = null; }));
  const attempt = (d, store, mode, f) => new Promise((resolve, reject) => {
    let tx;
    // A closed connection refuses to start a transaction at all.
    try { tx = d.transaction(store, mode); } catch (e) { reject(e?.name === "InvalidStateError" ? { ended: true, cause: e } : e); return; }
    const req = f(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    // WebKit reports a transaction its IndexedDB server dropped as an UnknownError ("Attempt to delete range from
    // database without an in-progress transaction"): that too is a connection that ended, not a fault in the data.
    // So is an AbortError: the aborted request's own, which reaches onerror before onabort.
    const fault = (e) => (e && e.name !== "UnknownError" && e.name !== "AbortError" ? e : { ended: true, cause: e });
    tx.onerror = () => reject(fault(tx.error ?? req?.error));
    tx.onabort = () => reject(fault(tx.error));
  });
  return {
    // `f(objectStore)` returns the request whose result the promise gives. It may run more than once.
    async run(store, mode, f) {
      for (let n = 0; ; n++) {
        let d = null;
        try {
          d = await connection();
          return await attempt(d, store, mode, f);
        } catch (e) {
          if (d && !e?.ended) throw e; // no `d`: the reopen itself failed, so another try may open
          if (d) {
            if (db === d) db = null;
            try { d.close(); } catch {}
          }
          const cause = d ? e.cause : e;
          logFailed(`${store}: ${d ? "connection ended" : "reopen failed"}`, n, cause);
          if (closed || n >= RETRY_WAITS.length) throw new Error(failed, { cause });
          await sleep(RETRY_WAITS[n]);
        }
      }
    },
    close() { closed = true; db?.close(); },
  };
}
