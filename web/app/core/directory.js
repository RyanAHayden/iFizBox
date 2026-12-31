// The source directory's data (Find Sources): GET /api/directory.json from the server (worker/src/directory.js),
// read once per visit; offline, missing or empty gives an empty list, asked again next time. Listing and searching it reads no
// source's own URL.
//
//   loadDirectory()          -> the list: [{ url, name, icon, first, upd, via, stars, count, apps: [{ n, b, d, i, t }], flag? }]
//   submit(url), report(url, reason)   offer a link, or report a listed source ("malware" | "broken"): the server's
//                            answer, or an Error with its `code` ("refused" | "rate_limited" | ...) and message
//   directory()              the list as last read
//   recs()                   its sources as recommended.js entries (`dir`: the directory's own entry)
//   rowsFor(sources)         recommendedRows of them, marking the ones `sources` has
//   sortSources(rows, sort)  "new" | "updated" | "popular";  sortApps(rows, sort, per);  find(rows, q)
// SPDX-License-Identifier: GPL-3.0-or-later
import { recommendedRows } from "./sourcelist.js";
import { detectMode } from "./settings.js";
import { ACCOUNT_BASE } from "./account.js";

export const DIRECTORY_PATH = "/api/directory.json";
const WAIT_MS = 15000;

let list = [];
let loading = null;

const usable = (s) => /^https?:\/\//i.test(s?.url ?? "") && Array.isArray(s.apps) && s.apps.length > 0;

const base = () => (detectMode() === "site" ? "" : ACCOUNT_BASE); // the website's own origin, the app's server in the app

async function answer(path, init, wait, take) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
  try {
    return await take(await fetch(base() + path, { ...init, signal: stop.signal }));
  } finally {
    clearTimeout(timer);
  }
}

const read = () => answer(DIRECTORY_PATH, { cache: "no-cache" }, WAIT_MS, async (res) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const got = await res.json();
  if (!Array.isArray(got)) throw new Error("not a list");
  return got.filter(usable);
});

// The server reads a submitted source before it answers, so it gets longer.
async function send(path, body) {
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const offline = () => new Error("Check the connection and try again.");
  return answer(path, init, 3 * WAIT_MS, async (res) => {
    const got = await res.json().catch(() => null);
    if (res.ok && got) return got;
    throw got?.error ? Object.assign(new Error(got.error), { code: got.code }) : offline();
  }).catch((e) => { throw e.code ? e : offline(); });
}
export const submit = (url) => send("/api/directory/submit", { url });
export const report = (url, reason) => send("/api/directory/report", { url, reason });

export const loadDirectory = () => (loading ??= read().then((l) => { if (!l.length) loading = null; return (list = l); }, () => { loading = null; return list; }));
export const directory = () => list;
export const slash = (u) => String(u ?? "").trim().toLowerCase().replace(/\/+$/, "");
export const recs = () => list.map((s) => ({ kind: "source", name: s.name, url: s.url, tag: "dev", why: names(s), dir: s }));
export const rowsFor = (sources) => recommendedRows(recs(), sources, { jailbroken: false, previews: new Map() });
export const names = (s) => { if (s.count === 1 && s.apps[0].d) return s.apps[0].d; const n = s.apps.slice(0, 3).map((a) => a.n); return n.join(", ") + (s.count > n.length ? ` and ${s.count - n.length} more` : ""); };
export const stars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}k stars` : n === 1 ? "1 star" : `${n} stars`);
export function ago(day, now = Date.now()) {
  if (!day) return "";
  const d = Math.max(0, Math.floor((now - Date.parse(`${day}T00:00:00Z`)) / 864e5));
  if (d < 1) return "today";
  if (d < 2) return "yesterday";
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  if (d < 700) return `${Math.round(d / 30)} months ago`;
  return `${Math.round(d / 365)} years ago`;
}
// One row per app (bundle ID and name: YouTube mods share an ID): the first source in the order shown keeps it.
const once = (list) => { const seen = new Set(); return list.filter(({ app }) => { const k = `${app.b} ${app.n.toLowerCase()}`; return !seen.has(k) && seen.add(k); }); };
const by = { new: (s) => s.first ?? "", updated: (s) => s.upd ?? "", popular: (s) => s.stars ?? -1 };
const down = (f) => (a, b) => (f(a) < f(b) ? 1 : f(a) > f(b) ? -1 : 0);
export const sortSources = (rows, sort) => [...rows].sort((a, b) => down(by[sort])(a.rec.dir, b.rec.dir));
// Apps: at most `per` from one source, so a big source can't fill the page.
export function sortApps(rows, sort, per = 1) {
  const out = sortSources(rows, sort).flatMap((row) => row.rec.dir.apps.slice(0, per).map((app) => ({ row, app })));
  return once(sort === "updated" ? out.sort(down((x) => x.app.t ?? "")) : out);
}
export function find(rows, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (t) => words.every((w) => t.toLowerCase().includes(w));
  return { apps: once(rows.flatMap((row) => row.rec.dir.apps.filter((a) => hit(`${a.n} ${a.d}`)).map((app) => ({ row, app })))).slice(0, 40),
    sources: rows.filter((r) => hit(`${r.label} ${r.rec.url}`)) };
}
