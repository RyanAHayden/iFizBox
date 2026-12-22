// F601: the app log, one log of everything the page did, for Settings > Console Logs > Share All Logs. Console Logs
// keep install runs only (core/runlog via screens/queue.js); this keeps the rest, so a hang ("Loading Data" for
// minutes) leaves something to send:
//   console.warn / console.error, uncaught errors and rejections, page routes (install below)
//   bridge calls that fail or take longer than SLOW_MS (install wraps ifizboxNative.call)
//   each source fetch and load (fetchLine, sourceLine: catalog.js, core/sources.js, backend-http.js, backend-native.js)
// A ring of the newest CAP characters, kept in IndexedDB (one record) across launches; the shell keeps its own lines
// in a file (native/Sources/AppLog.swift, app.log), and allLogsText merges the two by time for the shared file.
//
//   log(text)                         one line, stamped now
//   install({ win })                  the hooks, once, from app.js (applog-start.js)
//   text() -> the page's log, oldest first (what was kept from earlier launches included, once loaded)
//   allLogsText({ info, web, native, runs, now }) -> the shared file's text
// SPDX-License-Identifier: GPL-3.0-or-later
import { NAME } from "../brand.js";

export const CAP = 1_000_000; // characters the page keeps; the shell keeps about as much again
export const SLOW_MS = 5000; // a bridge call this slow is logged even when it answers
export const LINE_CAP = 4000; // one entry's characters (a long stack, a huge error body)

// A ring of entries: pushing past `cap` characters drops the oldest. An entry is one line, or a first line and
// continuation lines that start with a space (a stack); entries are joined with "\n".
export function createRing(cap = CAP) {
  let entries = [], size = 0, head = 0;
  const trim = () => {
    while (size > cap && entries.length - head > 1) size -= entries[head++].length + 1;
    if (head > 1024 && head * 2 > entries.length) { entries = entries.slice(head); head = 0; }
  };
  return {
    push(entry) {
      const e = String(entry).length > LINE_CAP ? String(entry).slice(0, LINE_CAP) + " …" : String(entry);
      entries.push(e);
      size += e.length + 1;
      trim();
    },
    // Lines kept from an earlier launch go before the ones logged since.
    prepend(text) {
      const old = splitEntries(text);
      entries = [...old, ...entries.slice(head)];
      head = 0;
      size = entries.reduce((n, e) => n + e.length + 1, 0);
      trim();
    },
    clear() { entries = []; head = 0; size = 0; },
    text: () => entries.slice(head).join("\n"),
    get size() { return size; },
    get length() { return entries.length - head; },
  };
}

// Entries of a log's text: a line that starts with a space belongs to the entry above it.
export function splitEntries(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    if (/^\s/.test(line) && out.length) out[out.length - 1] += "\n" + line;
    else out.push(line);
  }
  return out;
}

export const stamp = (t) => new Date(t).toISOString();

// A URL as the log shows it: no user name or password, no query (a paid repo's token stays out of a shared file).
export function redact(url) {
  try {
    const u = new URL(String(url));
    u.username = ""; u.password = "";
    const q = u.search ? "?…" : "";
    u.search = ""; u.hash = "";
    return u.href + q;
  } catch {
    return String(url).replace(/[?#].*$/, "?…");
  }
}

export function size(bytes) {
  if (!Number.isFinite(bytes)) return "? bytes";
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const ms = (n) => `${Math.round(n)} ms`;
const NO_STACK = { stack: false };

// One request for a source's files: fetch <url>: HTTP 200, 1.2 MB in 340 ms | failed after 30000 ms: why
export function fetchLine({ url, status, bytes, ms: took, error } = {}) {
  const head = `fetch ${redact(url)}:`;
  if (error) return `${head} ${status ? `HTTP ${status}, ` : ""}failed after ${ms(took)}: ${errorText(error, NO_STACK)}`;
  return `${head} HTTP ${status ?? "?"}, ${size(bytes)} in ${ms(took)}`;
}

// One source's packages loaded into the catalog, or a Sources refresh of one source:
//   source <url> (load): 1.2 MB in 340 ms, parsed in 80 ms, 1234 packages
//   source <url> (refresh): failed after 60000 ms: Not Responding
export function sourceLine({ url, what = "load", bytes, ms: took, parseMs, count, error } = {}) {
  const head = `source ${redact(url)} (${what}):`;
  if (error) return `${head} failed after ${ms(took)}: ${errorText(error, NO_STACK)}`;
  const parts = [];
  if (Number.isFinite(bytes)) parts.push(`${size(bytes)} in ${ms(took)}`); else parts.push(`in ${ms(took)}`);
  if (Number.isFinite(parseMs)) parts.push(`parsed in ${ms(parseMs)}`);
  if (Number.isFinite(count)) parts.push(`${count} packages`);
  return `${head} ${parts.join(", ")}`;
}

export function bridgeLine(method, took, error) {
  return error ? `bridge ${method} failed after ${ms(took)}: ${errorText(error, NO_STACK)}` : `bridge ${method} answered after ${ms(took)}`;
}

// An Error or any value as text; with `stack`, an Error's frames go on continuation lines (source and bridge lines
// leave them out: the URL and the reason say it).
const isFrame = (l) => l.startsWith("at ") || l.includes("@");
export function errorText(e, { stack = true } = {}) {
  if (e instanceof Error || (e && typeof e === "object" && "message" in e && "stack" in e)) {
    const head = `${e.code ? `${e.code}: ` : ""}${e.message || e.name || "Error"}`;
    if (!stack) return head;
    // V8's stack starts with "Error: message" again; WebKit's is frames only
    const frames = String(e.stack || "").split("\n").map((l) => l.trim()).filter((l, i) => l && (i > 0 || isFrame(l))).slice(0, 12);
    return [head, ...frames.map((l) => `    ${l}`)].join("\n");
  }
  if (typeof e === "string") return e;
  try { return JSON.stringify(e) ?? String(e); } catch { return String(e); }
}

const argsText = (args) => args.map((a) => (typeof a === "string" ? a : errorText(a))).join(" ");

// ---- the page's log ---------------------------------------------------------------------------------------

const ring = createRing();
let clock = () => Date.now();
let store = null, loaded = null, saveTimer = null;

export function log(text, at = clock()) {
  ring.push(`${stamp(at)} ${String(text).replace(/\n(?!\s)/g, "\n    ")}`);
  saveSoon();
}

export const text = () => ring.text();

// One IndexedDB record ("ifizbox-applog", store "log", key "text"); none in node (the tests pass their own).
export function idbStore(idb = globalThis.indexedDB) {
  if (!idb) return null;
  let db = null;
  const open = () => (db ??= new Promise((resolve, reject) => {
    const req = idb.open("ifizbox-applog", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("log");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const tx = (mode, f) => open().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction("log", mode);
    const r = f(t.objectStore("log"));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
  }));
  return { load: () => tx("readonly", (s) => s.get("text")), save: (v) => tx("readwrite", (s) => s.put(v, "text")) };
}

export const SAVE_MS = 1000;
function saveSoon() {
  if (!store || saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; save(); }, SAVE_MS);
  saveTimer?.unref?.();
}
export function save() {
  if (!store) return Promise.resolve();
  return (loaded ?? Promise.resolve()).then(() => store.save(ring.text())).catch(() => {});
}

// For the tests: a fresh log over `s` (a { load, save } store), `now` its clock.
export function reset({ s = null, now = () => Date.now() } = {}) {
  ring.clear();
  clock = now;
  store = s;
  loaded = s ? Promise.resolve(s.load()).then((old) => { if (old) ring.prepend(old); }).catch(() => {}) : null;
  return loaded ?? Promise.resolve();
}
export const ready = () => loaded ?? Promise.resolve();

// ---- the hooks --------------------------------------------------------------------------------------------

// The shell's fetches for sources (backend-native.js `raw`): each gets a fetchLine, answered or not. -> `p`
export const NET_LOGGED = new Set(["net.fetch", "net.packages"]);
export function timedNet(method, params, p) {
  if (!NET_LOGGED.has(method) || !p?.then) return p;
  const t0 = clock();
  const url = params?.url ?? `${params?.dir ?? ""}Packages`;
  p.then((r) => log(fetchLine({ url, status: r?.status ?? 200, ms: clock() - t0,
    bytes: r?.body != null ? Math.floor(String(r.body).length * 3 / 4) : r?.text?.length })),
  (e) => log(fetchLine({ url, status: e?.status, ms: clock() - t0, error: e })));
  return p;
}

// The website's proxy fetches (backend-http.js call): `p` resolves to the Response. -> `p`
export function timedFetch(url, p) {
  const t0 = clock();
  p.then((res) => log(fetchLine({ url, status: res?.status, ms: clock() - t0,
    bytes: Number(res?.headers?.get?.("content-length")) || undefined })),
  (e) => log(fetchLine({ url, status: e?.status, ms: clock() - t0, error: e })));
  return p;
}

// One source's load or refresh, timed: `f` gives { bytes, parseMs, count } (any of them), or throws. -> f's answer
export async function timedSource(url, what, f) {
  const t0 = clock();
  try {
    const r = await f();
    log(sourceLine({ url, what, ms: clock() - t0, ...(r?.error ? { error: r.error } : {}), bytes: r?.bytes, parseMs: r?.parseMs, count: r?.count }));
    return r;
  } catch (e) {
    log(sourceLine({ url, what, ms: clock() - t0, error: e }));
    throw e;
  }
}

let installed = false;
export function install({ win = globalThis, s = idbStore(win.indexedDB), now = () => Date.now() } = {}) {
  if (installed) return;
  installed = true;
  clock = now;
  store = s;
  loaded = s ? Promise.resolve(s.load()).then((old) => { if (old) ring.prepend(old); }).catch(() => {}) : null;
  const con = win.console;
  for (const level of ["warn", "error"]) {
    const orig = con?.[level];
    if (typeof orig !== "function") continue;
    con[level] = function (...args) {
      try { log(`console.${level}: ${argsText(args)}`); } catch { /* the log never breaks the page */ }
      return orig.apply(this, args);
    };
  }
  win.addEventListener?.("error", (e) => {
    if (!e || e.target && e.target !== win && e.target.tagName) return; // a failed image or script tag
    log(`uncaught: ${e.error ? errorText(e.error) : e.message}${e.filename ? ` (${e.filename}:${e.lineno}:${e.colno})` : ""}`);
  });
  win.addEventListener?.("unhandledrejection", (e) => log(`unhandled rejection: ${errorText(e?.reason)}`));
  const where = () => win.location?.hash || "#/";
  win.addEventListener?.("hashchange", () => log(`route ${where()}`));
  win.addEventListener?.("pagehide", () => { save(); });
  win.document?.addEventListener?.("visibilitychange", () => {
    log(`page ${win.document.visibilityState}`);
    if (win.document.visibilityState === "hidden") save();
  });
  wrapBridge(win.ifizboxNative);
  log(`start ${NAME} page, ${win.ifizboxNative?.mode ?? (win.ifizboxNative ? "app" : "site")}, ${where()}`);
}

// ifizboxNative.call, timed: a call that fails or answers after SLOW_MS gets a line. ui.* waits on the person
// (an alert, a sheet), so only its failures count.
export function wrapBridge(native, { now = () => Date.now() } = {}) {
  if (!native?.call || native.call.applog) return;
  const inner = native.call;
  const wrapped = function (method, params, onEvent) {
    const t0 = now();
    const p = inner.call(this, method, params, onEvent);
    if (method === "app.log" || NET_LOGGED.has(method) || !p?.then) return p; // net.*: timedNet's lines
    p.then(() => {
      const took = now() - t0;
      if (took > SLOW_MS && !String(method).startsWith("ui.")) log(bridgeLine(method, took));
    }, (e) => log(bridgeLine(method, now() - t0, e)));
    return p;
  };
  wrapped.applog = true;
  native.call = wrapped;
}

// ---- the shared file --------------------------------------------------------------------------------------

const ENTRY_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\s/;

// The page's and the shell's entries as one list by time, each tagged with where it came from. An entry with no
// time stays after the one before it.
export function mergeLogs(sides) {
  const all = [];
  for (const [tag, t] of Object.entries(sides)) {
    let last = 0;
    for (const e of splitEntries(t)) {
      const m = ENTRY_TIME.exec(e);
      const at = m ? Date.parse(m[1]) : last;
      last = at;
      all.push({ at, e: m ? `${m[1]} [${tag}] ${e.slice(m[0].length)}` : `[${tag}] ${e}`, n: all.length });
    }
  }
  return all.sort((a, b) => a.at - b.at || a.n - b.n).map((x) => x.e).join("\n");
}

const buildName = (mode) => (mode === "jailbreak" ? "jailbreak" : mode === "sideload" ? "Lite" : "website");

export function fileName(now = Date.now()) {
  return `${NAME} Logs ${stamp(now).slice(0, 16).replace("T", " ").replace(":", "-")}.txt`;
}

// `info`: { mode, version, build, ios, machine } (screens/queue.js reportInfoNow). `runs`: Console Logs' entries,
// each with its text.
export function allLogsText({ info = {}, web = "", native = "", runs = [], now = Date.now() } = {}) {
  const version = info.version ? `${info.version}${info.build ? ` (${info.build})` : ""}` : "unknown";
  const out = [
    `${NAME} logs, saved ${stamp(now)}`,
    `${NAME}: ${version}, ${buildName(info.mode)}`,
    `iOS: ${info.ios || "unknown"}`,
    `Device: ${info.machine || "unknown"}`,
    "",
    "== App log, oldest first ([page]: the pages, [app]: the app around them) ==",
    mergeLogs(native ? { page: web, app: native } : { page: web }) || "(empty)",
    "",
  ];
  out.push(`== Console Logs (${runs.length}) ==`);
  for (const r of runs) {
    out.push("", `-- ${r.title || "Run"} · ${Number.isFinite(r.at) ? stamp(r.at) : ""} · ${r.status ?? r.state ?? ""}`.trimEnd(), String(r.text ?? "").replace(/\s+$/, ""));
  }
  return out.join("\n") + "\n";
}
