// F648a: the server list for Find Sources: app sources collected by the cron, kept in their own D1 database (binding
// DIRECTORY), so a phone reads one list from here and never a source it hasn't added.
//
//   GET /api/directory.json        [{url, name, icon, first, upd, via, stars, count, apps: [{n, b, d, i, t}]}]: `first`
//                                  and `upd` are days (YYYY-MM-DD; upd and t "" or null when the source says none),
//                                  `via` "iOS-Hub" | "GitHub", `stars` the source's GitHub repo's or null, `count`
//                                  every app, `apps` the newest APPS_MAX. Cached LIST_TTL_S. Without DIRECTORY: [].
//   GET /api/directory/icon/<id>   a listed source's icon, fetched here, so a phone never contacts its host
//   POST /api/directory/submit, /api/directory/report   F648j: see src/directory-submit.js. A submitted source (via
//                                  "user", "" in the list) is listed only once a person approved it.
//   scheduled()                    the DIRECTORY_CRON trigger: once a day the two discoveries (iOS-Hub's registry,
//                                  MIT, github.com/CaseyCZ/iOS-Hub; GitHub's source topics), then up to PER_RUN sources
//                                  read again. Its own trigger, so it has a run's outside requests to itself.
//
// What is listed: never a source on the piracy list (core/warnings.js, and lists.json's warnings), never one a person
// refused (approved = -1). Else one a person checked: in iOS-Hub's registry with a review status, approved here
// (approved = 1), or Recommended / Known Safe in lists.json; or one with MIN_VOTES trust votes, TRUST_SHARE of them
// Trust (src/sourcevotes.js). What a source says about itself (words like premium or cracked) decides nothing.
//
// Outgoing fetches: env.FETCH when given, literal private hosts refused before and after redirects (src/ssrf.js),
// TIMEOUT_MS for the whole answer, byte caps. Names and descriptions are kept as plain text, cut short.
// SPDX-License-Identifier: GPL-3.0-or-later
import { str, httpUrl } from "../../web/app/core/altparse.js";
import { sourceWarning, inputHost } from "../../web/app/core/warnings.js";
import { NAME } from "../../web/app/brand.js";
import { blockedHost } from "./ssrf.js";
import { MIN_VOTES } from "./sourcevotes.js";
import * as writes from "./directory-submit.js";

export const DIRECTORY_PATH = "/api/directory.json", ICON_PATH = "/api/directory/icon/";
export const DIRECTORY_CRON = "15 * * * *"; // the wrangler files' second trigger
export const isDirectoryPath = (p) => p === DIRECTORY_PATH || p.startsWith(ICON_PATH) || p === writes.SUBMIT_PATH || p === writes.REPORT_PATH;

const MB = 1024 * 1024;
export const REGISTRY_URL = "https://raw.githubusercontent.com/CaseyCZ/iOS-Hub/main/sources/registry.json";
export const TOPICS = ["altstore-source", "sidestore-source"];
export const FILES = ["apps.json", "source.json", "altstore-source.json"]; // where a topic's repo keeps its source
export const SOURCE_MAX = 3 * MB, RUN_BYTES = 6 * MB, REGISTRY_MAX = MB, ICON_MAX = 2 * MB, TIMEOUT_MS = 15000;
export const APPS_MAX = 60, LISTED_MAX = 250, ROWS_MAX = 600, NAME_MAX = 80;
// A run's outside requests: Workers Free allows 50, redirects counting.
export const PER_RUN = 10, RUN_REQUESTS = 36, FAILS_MAX = 8, TRUST_SHARE = 0.8;
export const LIST_TTL_S = 1800, ICON_TTL_S = 86400;
const DAY = 86400, DISCOVER_S = DAY, AGAIN_S = 6 * 3600, STARS_S = 7 * DAY;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type" };
const json = (body, cache = "no-store", status = 200) => new Response(JSON.stringify(body), { status,
  headers: { "Content-Type": "application/json", "Cache-Control": cache, "X-Content-Type-Options": "nosniff", ...CORS } });
const notFound = () => new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", ...CORS } });

// ---- reading what sources say ------------------------------------------------------------------------------------

// One line of plain text, at most `max` characters: no control characters or direction overrides.
export function plainText(v, max = NAME_MAX) {
  const s = str(v).slice(0, 4 * max).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
  return [...s].slice(0, max).join("").trim();
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// A source's date as "YYYY-MM-DD", or "" when it can't be read, is before 2008 or is in the future: ISO, 2026/3/5,
// 2026.03.05, 05.03.2026 and 5/3/2026 (day first unless only the month-first reading is a date), "5 March 2026",
// "March 5, 2026", epoch seconds or milliseconds.
export function isoDay(v, now = Date.now()) {
  const s = str(v);
  let y, m, d, x;
  if (/^\d{10}(\d{3})?$/.test(s)) {
    const t = new Date(Number(s) * (s.length === 10 ? 1000 : 1));
    [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s))) [y, m, d] = x.slice(1).map(Number);
  else if ((x = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) [y, m, d] = x.slice(1).map(Number);
  else if ((x = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})(?!\d)/.exec(s))) {
    [d, m, y] = [Number(x[1]), Number(x[3]), Number(x[4])];
    if (m > 12) [d, m] = [m, d];
  } else {
    const month = (w) => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
    if ((x = /(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?,?[ -](\d{4})/.exec(s))) [d, m, y] = [Number(x[1]), month(x[2]), Number(x[3])];
    else if ((x = /([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})/.exec(s))) [m, d, y] = [month(x[1]), Number(x[2]), Number(x[3])];
    else return "";
  }
  const t = Date.UTC(y, m - 1, d);
  if (!(y >= 2008) || new Date(t).getUTCMonth() !== m - 1 || new Date(t).getUTCDate() !== d || t > now + DAY * 1000) return "";
  return new Date(t).toISOString().slice(0, 10);
}

// A URL this server may fetch: http(s), no user info, not a literal private host, not on the piracy list.
export function publicUrl(v, warned = () => false) {
  const s = httpUrl(v);
  if (!s || s.length > 1000) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  return u.username || u.password || blockedHost(u.hostname) || warned(u.href) ? null : u.href;
}

// An AltStore (or ESign) source's JSON -> {name, icon, upd, count, apps: [{n, b, d, i, t}]} with icon URLs, newest
// apps first, or null when it lists no app with a download.
export function readSource(body, now = Date.now()) {
  if (!body || typeof body !== "object" || !Array.isArray(body.apps)) return null;
  const seen = new Map();
  for (const a of body.apps.slice(0, 5000)) {
    if (!a || typeof a !== "object") continue;
    const versions = Array.isArray(a.versions) ? a.versions.filter((v) => v && typeof v === "object").slice(0, 100) : [];
    const n = plainText(a.name), b = plainText(a.bundleIdentifier, 155);
    if (!n || !(str(a.downloadURL) || versions.some((v) => str(v.downloadURL)))) continue;
    const t = [a, ...versions].map((v) => isoDay(v.date ?? v.versionDate, now)).reduce((x, y) => (y > x ? y : x), "");
    const key = `${b}\n${n.toLowerCase()}`, had = seen.get(key); // one app, listed once a version (F42)
    if (had) { if (t > had.t) had.t = t; continue; }
    seen.set(key, { n, b, d: plainText(a.subtitle) || plainText(a.developerName), i: httpUrl(a.iconURL) ?? "", t });
  }
  if (!seen.size) return null;
  const apps = [...seen.values()].sort((x, y) => (x.t < y.t ? 1 : x.t > y.t ? -1 : 0));
  return { name: plainText(body.name), icon: httpUrl(body.iconURL) ?? httpUrl(body.sourceicon) ?? apps.find((a) => a.i)?.i ?? "",
    upd: apps[0].t || null, count: apps.length, apps: apps.slice(0, APPS_MAX) };
}

// A source's place, as core/safe-sources.js placeOf (test-directory.mjs holds them equal; that module starts a page's
// list check on import): "gh:<user>/<repo>" for GitHub-hosted ones, else the host.
export function place(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase(), parts = u.pathname.split("/").filter(Boolean);
  const gh = (user, repo) => `gh:${user.toLowerCase()}/${repo.replace(/\.git$/, "").toLowerCase()}`;
  if (/^((www\.)?github\.com|raw\.githubusercontent\.com)$/.test(host) && parts.length > 1) return gh(parts[0], parts[1]);
  const io = /^([a-z0-9][a-z0-9-]{0,38})\.github\.io$/.exec(host);
  if (io) return gh(io[1], parts.length > 1 ? parts[0] : "");
  return inputHost(url);
}
const repoOf = (url) => { const m = /^gh:([a-z0-9-]+\/[a-z0-9._-]+)$/.exec(place(url) ?? ""); return m ? m[1] : null; };
const keyOf = (url) => url.toLowerCase().replace(/\/+$/, "");

// ---- storage -----------------------------------------------------------------------------------------------------

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS directory_sources (key TEXT PRIMARY KEY, url TEXT NOT NULL, place TEXT NOT NULL,
    via TEXT NOT NULL, reviewed INTEGER NOT NULL DEFAULT 0, approved INTEGER NOT NULL DEFAULT 0, first TEXT NOT NULL,
    tried INTEGER NOT NULL DEFAULT 0, fails INTEGER NOT NULL DEFAULT 0, stars INTEGER, starred INTEGER NOT NULL DEFAULT 0,
    data TEXT)`,
  "CREATE TABLE IF NOT EXISTS directory_icons (id TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (id, source))",
  "CREATE INDEX IF NOT EXISTS directory_icons_source ON directory_icons (source)",
  "CREATE TABLE IF NOT EXISTS directory_state (k TEXT PRIMARY KEY, at INTEGER NOT NULL)",
  ...writes.SCHEMA,
];
// submitted and not yet looked at: after every other row, so a flood of links can't push those out of a LIMIT
const HELD = "(via = 'user' AND approved = 0)";
const ready = new WeakMap();
export function schema(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; }));
  return ready.get(db);
}
const all = async (db, sql, ...v) => (await db.prepare(sql).bind(...v).all()).results ?? [];

// ---- fetching ----------------------------------------------------------------------------------------------------

// The answer's bytes (at most `max`, TIMEOUT_MS for all of it) and where the redirects ended; throws otherwise.
async function read(url, max, { fetcher, headers = {}, warned, count = () => {} }) {
  if (!publicUrl(url, warned)) throw new Error("refused");
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetcher(url, { signal: ac.signal, redirect: "follow", headers: { "User-Agent": `${NAME} directory`, ...headers } });
    const final = r.url || url;
    const large = Number(r.headers.get("content-length") || 0) > max;
    if (!r.ok || !publicUrl(final, warned) || large) {
      r.body?.cancel?.();
      throw new Error(!r.ok ? `HTTP ${r.status}` : large ? "too big" : "refused");
    }
    const reader = r.body.getReader(), parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      count(value.byteLength); // a read that fails counts too
      if (n > max) { reader.cancel().catch(() => {}); throw new Error("too big"); }
      parts.push(value);
    }
    const bytes = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.byteLength; }
    return { bytes, final };
  } finally { clearTimeout(timer); }
}
const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ""));

// lists.json as deployed: the hosts it warns about and the places a person picked (Recommended, Known Safe).
async function curated(env) {
  let v = null;
  try {
    const r = await env.ASSETS?.fetch(new Request("https://assets.local/lists.json"));
    if (r?.ok) v = await r.json();
  } catch { /* none */ }
  const hosts = new Set((v?.warnings ?? []).map((w) => str(w?.host).toLowerCase()));
  // a warned host's subdomains too, as core/warnings.js hostWarning does
  const warnedHost = (h) => h.includes(".") && (hosts.has(h) || warnedHost(h.slice(h.indexOf(".") + 1)));
  const warned = (url) => Boolean(sourceWarning(url)) || warnedHost(inputHost(url) ?? "");
  const picked = new Set([...(v?.knownSafe ?? []), ...(v?.recommended ?? []).filter((r) => r?.kind === "source")]
    .map((e) => place(str(e?.url))).filter(Boolean));
  return { warned, picked };
}

// Places enough devices voted Trust for.
async function trustedPlaces(env) {
  if (!env.REVIEWS?.prepare) return new Set();
  try {
    const rows = await all(env.REVIEWS, "SELECT source, COUNT(*) AS n, SUM(trust) AS t FROM source_votes GROUP BY source HAVING COUNT(*) >= ?", MIN_VOTES);
    return new Set(rows.filter((r) => Number(r.t) >= TRUST_SHARE * Number(r.n)).map((r) => r.source));
  } catch { return new Set(); } // no vote yet: no table
}

export async function gate(env) {
  const { warned, picked } = await curated(env);
  const trusted = await trustedPlaces(env);
  // a refusal holds for its whole place, so a source that changes its address stays refused
  const refused = new Set((await all(env.DIRECTORY, "SELECT place FROM directory_sources WHERE approved = -1")).map((r) => r.place));
  const listed = (row, final) => !refused.has(row.place) && !warned(row.url) && !(final && warned(final))
    && (row.approved === 1 || (row.via !== "user" && (row.reviewed === 1 || picked.has(row.place) || trusted.has(row.place))));
  return { warned, listed, refused };
}

// ---- the list and the icons --------------------------------------------------------------------------------------

async function list(env, origin) {
  const db = env.DIRECTORY;
  await schema(db);
  const { listed } = await gate(env);
  const icon = (id) => (id ? `${origin}${ICON_PATH}${id}` : "");
  const out = [], flagged = await writes.flags(db);
  for (const row of await all(db, `SELECT * FROM directory_sources WHERE data IS NOT NULL AND approved >= 0 ORDER BY ${HELD} LIMIT ?`, ROWS_MAX)) {
    let s;
    try { s = JSON.parse(row.data); } catch { continue; }
    if (!listed(row, s.final)) continue;
    out.push({ url: row.url, name: s.name || inputHost(row.url), icon: icon(s.icon), first: row.first, upd: s.upd,
      via: row.via === "user" ? "" : row.via, stars: row.stars, count: s.count, apps: s.apps.map((a) => ({ ...a, i: icon(a.i) })),
      ...(flagged.has(row.key) ? { flag: flagged.get(row.key) } : {}) });
  }
  return out.sort((a, b) => ((a.upd ?? "") < (b.upd ?? "") ? 1 : -1)).slice(0, LISTED_MAX);
}

// The raster formats by their first bytes (never SVG, which can run script), whatever the host calls them.
export function imageType(b) {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (at(0, "\x89PNG")) return "image/png";
  if (at(0, "\xff\xd8\xff")) return "image/jpeg";
  if (at(0, "GIF8")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  return null;
}

async function icon(env, id, fetcher) {
  const db = env.DIRECTORY;
  await schema(db);
  const rows = await all(db, `SELECT i.url AS icon, s.url, s.place, s.via, s.approved, s.reviewed, s.data FROM directory_icons i
    JOIN directory_sources s ON s.key = i.source WHERE i.id = ? ORDER BY ${HELD} LIMIT 20`, id);
  if (!rows.length) return notFound();
  const { warned, listed } = await gate(env);
  const row = rows.find((r) => r.data && listed(r, JSON.parse(r.data).final));
  if (!row) return notFound();
  const { bytes } = await read(row.icon, ICON_MAX, { fetcher, warned });
  const type = imageType(bytes);
  if (!type) return notFound();
  return new Response(bytes, { headers: { "Content-Type": type, "Cache-Control": `public, max-age=${ICON_TTL_S}`,
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", ...CORS } });
}

// ---- Submit and Report (src/directory-submit.js) -----------------------------------------------------------------

const fail = (code, error, status = 400) => json({ code, error }, "no-store", status);
const cant = (error) => fail("refused", error);
// one source however its address is spelled: http or https, any case, a closing slash
const addressOf = (url) => keyOf(url).replace(/^https?:\/\//, "");
// the same source: its address, or the same GitHub repo
const same = (row, url) => addressOf(row.url) === addressOf(url) || (repoOf(url) !== null && repoOf(row.url) === repoOf(url));

// What the database already says about `url`: an answer, or null with the unread rows a submission replaces.
async function known(db, { listed, refused }, url) {
  const at = place(url), address = addressOf(url);
  if (refused.has(at)) return { answer: cant("This source was checked and isn't listed.") };
  // its own address or repo, or where another one's redirects ended
  const rows = (await all(db, "SELECT * FROM directory_sources WHERE place = ? OR instr(lower(json_extract(data, '$.final')), ?) > 0", at, address))
    .map((r) => ({ ...r, read: r.data ? JSON.parse(r.data) : null }))
    .filter((r) => same(r, url) || (r.read?.final && addressOf(r.read.final) === address));
  for (const r of rows) {
    if (r.read) return { answer: json({ status: listed(r, r.read.final) ? "listed" : "waiting", name: r.read.name || inputHost(r.url) }) };
  }
  // not read yet, but it will be listed once it is (registry, approval, a picked or trusted place): its row stands
  if (rows.some((r) => r.via === "iOS-Hub" || listed(r))) return { answer: json({ status: "waiting", name: "" }) };
  return { answer: null, unread: rows };
}

async function submit(req, env, fetcher, now) {
  const db = env.DIRECTORY;
  const given = str((await writes.bodyOf(req))?.url);
  if (!(await writes.allowWrite(db, env, req, "submit", now))) return fail("rate_limited", "Too many links from here. Try again later.", 429);
  const g = await gate(env);
  if (httpUrl(given) && g.warned(given)) return cant("This is a known piracy source.");
  const url = publicUrl(given, g.warned);
  if (!url) return cant("Use a public http or https link.");
  let had = await known(db, g, url);
  if (had.answer) return had.answer;
  let got;
  try {
    const { bytes, final } = await read(url, SOURCE_MAX, { fetcher, warned: g.warned });
    const s = readSource(parse(bytes), now);
    if (!s) return cant("There are no apps in this source.");
    got = { ...s, final };
  } catch (e) {
    if (e?.message === "too big") return cant("This source is too large to read.");
    if (e?.message === "refused") return cant("This link leads to a place that can't be listed.");
    return cant("Couldn't read an app source at this link.");
  }
  had = await known(db, g, got.final);
  if (had.answer) return had.answer;
  const key = keyOf(url), icons = await ownIcons(got, g.warned);
  const [, added] = await db.batch([
    // a full queue takes nothing away either
    db.prepare(`DELETE FROM directory_sources WHERE key IN (SELECT value FROM json_each(?))
      AND (SELECT COUNT(*) FROM directory_sources WHERE ${HELD}) < ?`).bind(JSON.stringify(had.unread.map((r) => r.key)), writes.HELD_MAX),
    // the cap is checked in the insert itself; the same link sent twice at once is kept once
    db.prepare(`INSERT INTO directory_sources (key, url, place, via, first, tried, data) SELECT ?, ?, ?, 'user', ?, ?, ?
      WHERE (SELECT COUNT(*) FROM directory_sources WHERE ${HELD}) < ? ON CONFLICT (key) DO NOTHING`)
      .bind(key, url, place(url), new Date(now).toISOString().slice(0, 10), Math.floor(now / 1000), JSON.stringify(got), writes.HELD_MAX),
  ]);
  if (!added.meta?.changes) {
    if (await db.prepare("SELECT 1 FROM directory_sources WHERE key = ?").bind(key).first()) return json({ status: "waiting", name: got.name || inputHost(url) });
    return fail("unavailable", "Too many links are waiting to be checked. Try again later.", 503);
  }
  await db.batch(iconRows(db, key, icons));
  return json({ status: "held", name: got.name || inputHost(url), count: got.count });
}

async function report(req, env, now) {
  const db = env.DIRECTORY, body = await writes.bodyOf(req), url = str(body?.url);
  if (!url || !writes.REPORT_REASONS.includes(body.reason)) return fail("bad_request", 'Send JSON: {url, reason: "malware" | "broken"}.');
  if (!(await writes.allowWrite(db, env, req, "report", now))) return fail("rate_limited", "Too many reports from here. Try again later.", 429);
  const { listed } = await gate(env);
  // by the address the list gives: a topic's find is keyed by its repo, not its URL
  const row = (await all(db, "SELECT * FROM directory_sources WHERE url = ? AND data IS NOT NULL", url))
    .find((r) => listed(r, JSON.parse(r.data).final));
  if (!row) return fail("bad_request", "That source isn't listed.", 404);
  await writes.keepReport(db, env, req, row.key, body.reason, now);
  return json({ ok: true });
}

async function write(req, env, path, fetcher, now) {
  if (req.method !== "POST") return notFound();
  if (!env.DIRECTORY) return fail("unavailable", "This server keeps no source list.", 503);
  try {
    await schema(env.DIRECTORY);
    return await (path === writes.SUBMIT_PATH ? submit(req, env, fetcher, now) : report(req, env, now));
  } catch (e) {
    console.log(`directory: ${e?.message ?? e}`);
    return fail("unavailable", "The server couldn't take that. Try again later.", 503);
  }
}

export async function directory(req, env = {}, ctx = null, { fetcher = env.FETCH ?? globalThis.fetch, cache = env.LOOKUP_CACHE ?? globalThis.caches?.default ?? null, now = Date.now() } = {}) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  if (u.pathname === writes.SUBMIT_PATH || u.pathname === writes.REPORT_PATH) return write(req, env, u.pathname, fetcher, now);
  if (req.method !== "GET") return notFound();
  const id = u.pathname.startsWith(ICON_PATH) ? u.pathname.slice(ICON_PATH.length) : null;
  if (id !== null && !/^[0-9a-f]{32}$/.test(id)) return notFound();
  if (!env.DIRECTORY) return id === null ? json([]) : notFound();
  const key = new Request(`https://directory.ifizbox.internal/${encodeURIComponent(u.origin)}/${id ?? "list2"}`); // list2: past the empty lists 1.8.0 cached (B853)
  const hit = cache ? await cache.match(key).catch(() => null) : null;
  if (hit) return hit;
  let res;
  try {
    if (id === null) {
      const found = await list(env, u.origin);
      if (!found.length) return json([]); // nothing collected yet: never cached, or it stays empty once filled
      res = json(found, `public, max-age=${LIST_TTL_S}`);
    } else res = await icon(env, id, fetcher);
  } catch (e) {
    console.log(`directory: ${e?.message ?? e}`);
    return id === null ? json([]) : notFound();
  }
  if (cache && res.ok) {
    const put = cache.put(key, res.clone()).catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
  }
  return res;
}

// ---- the cron ----------------------------------------------------------------------------------------------------

const UPSERT = `INSERT INTO directory_sources (key, url, place, via, reviewed, approved, first, stars, starred)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET`;

// iOS-Hub's registry: its classic (not AltStore PAL only) sources. One a person there reviewed counts as checked,
// except its `community` entries (other people's collections, the big modded libraries among them): those wait.
async function fromRegistry(db, run, today) {
  const { bytes } = await run.get(REGISTRY_URL, REGISTRY_MAX);
  const entries = (parse(bytes).sources ?? []).filter((e) => e && (e.mode !== "pal" || e.urls?.classic));
  const found = [];
  for (const e of entries.slice(0, ROWS_MAX)) {
    const url = publicUrl(e.urls?.classic ?? e.url, run.warned);
    if (url?.startsWith("https:")) found.push({ url, reviewed: e.compliance?.reviewStatus && e.community !== true ? 1 : 0 });
  }
  if (!found.length) throw new Error("the registry lists nothing");
  const had = await all(db, "SELECT key, place, approved FROM directory_sources WHERE via = 'GitHub' OR (via = 'user' AND place LIKE 'gh:%')");
  const batch = [db.prepare("UPDATE directory_sources SET reviewed = 0 WHERE via = 'iOS-Hub'")];
  for (const { url, reviewed } of found) {
    const at = place(url), twin = had.filter((r) => r.place === at);
    // the registry's own entry takes over a repo found by the topics or submitted; a person's approval or refusal stays
    for (const r of twin) batch.push(db.prepare("DELETE FROM directory_sources WHERE key = ?").bind(r.key),
      db.prepare("DELETE FROM directory_icons WHERE source = ?").bind(r.key));
    batch.push(db.prepare(`${UPSERT} reviewed = excluded.reviewed, via = 'iOS-Hub'`)
      .bind(keyOf(url), url, at, "iOS-Hub", reviewed, twin.some((r) => r.approved === -1) ? -1 : twin.some((r) => r.approved === 1) ? 1 : 0, today, null, 0));
  }
  await db.batch(batch);
}

// GitHub's repos under the source topics, one row each; its file is looked for when the row is read.
async function fromTopic(db, run, topic, today, at) {
  const { bytes } = await run.get(`https://api.github.com/search/repositories?q=topic:${topic}&sort=stars&per_page=100`, 2 * MB, true);
  const known = new Set((await all(db, "SELECT place FROM directory_sources")).map((r) => r.place));
  const batch = [];
  for (const r of parse(bytes).items ?? []) {
    const repo = str(r?.full_name);
    if (!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) continue;
    const url = `https://raw.githubusercontent.com/${repo}/HEAD/${FILES[0]}`, where = `gh:${repo.toLowerCase()}`;
    if (known.has(where)) continue;
    batch.push(db.prepare(`${UPSERT} stars = excluded.stars`)
      .bind(where, url, where, "GitHub", 0, 0, isoDay(r.created_at, at * 1000) || today, Number(r.stargazers_count) || 0, at));
  }
  if (batch.length) await db.batch(batch);
}

const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
  .slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");

// One source read again. A failure keeps what was read before, until FAILS_MAX in a row.
async function refresh(db, run, row, at, nowMs) {
  // a topic's repo not read yet: its file is one of FILES, beside the first one's address
  const urls = row.via === "GitHub" && !row.data ? FILES.map((f) => row.url.replace(/[^/]*$/, f)) : [row.url];
  let got = null, url = row.url;
  // written down before the work: a run killed for CPU here doesn't start with this source again (B801)
  await db.prepare("UPDATE directory_sources SET tried = ?, fails = fails + 1 WHERE key = ?").bind(at, row.key).run();
  for (const u of urls) {
    try {
      const { bytes, final } = await run.get(u, SOURCE_MAX);
      const s = readSource(parse(bytes), nowMs);
      if (s) { got = { ...s, final }; url = u; break; }
    } catch { /* the next name, or a failed read */ }
  }
  if (!got) {
    if (row.fails + 1 >= FAILS_MAX) await db.batch([
      db.prepare("UPDATE directory_sources SET data = NULL WHERE key = ?").bind(row.key),
      db.prepare("DELETE FROM directory_icons WHERE source = ?").bind(row.key),
    ]);
    return;
  }
  const icons = await ownIcons(got, run.warned);
  let { stars, starred } = row;
  const repo = repoOf(url);
  if (repo && starred < at - STARS_S && !run.spent()) {
    try {
      stars = Number(parse((await run.get(`https://api.github.com/repos/${repo}`, MB, true)).bytes).stargazers_count) || 0;
      starred = at;
    } catch { /* keep the old count */ }
  }
  await db.batch([
    db.prepare("UPDATE directory_sources SET url = ?, tried = ?, fails = 0, stars = ?, starred = ?, data = ? WHERE key = ?")
      .bind(url, at, stars, starred, JSON.stringify(got), row.key),
    ...iconRows(db, row.key, icons),
  ]);
}

// A read source's icon URLs become our ids, in place; returns {id: URL} of those worth fetching.
async function ownIcons(got, warned) {
  const icons = new Map();
  const id = async (v) => {
    const u = publicUrl(v, warned);
    if (!u) return "";
    const h = await sha(u);
    icons.set(h, u);
    return h;
  };
  got.icon = await id(got.icon);
  for (const a of got.apps) a.i = await id(a.i);
  return icons;
}
const iconRows = (db, key, icons) => [
  db.prepare("DELETE FROM directory_icons WHERE source = ?").bind(key),
  ...[...icons].map(([h, u]) => db.prepare("INSERT INTO directory_icons (id, source, url) VALUES (?, ?, ?)").bind(h, key, u)),
];

export async function scheduled(event, env, ctx, { fetcher = env.FETCH ?? globalThis.fetch, now = Date.now() } = {}) {
  const db = env.DIRECTORY;
  if (!db) return { enabled: false };
  await schema(db);
  const at = Math.floor(now / 1000), today = new Date(now).toISOString().slice(0, 10);
  const { warned } = await curated(env);
  let requests = 0, bytes = 0;
  const run = {
    warned,
    spent: () => requests >= RUN_REQUESTS || bytes >= RUN_BYTES,
    // api: GitHub's API, with the token when the server has one (more requests an hour)
    async get(url, max, api = false) {
      requests++;
      const headers = api ? { Accept: "application/vnd.github+json", ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) } : {};
      const r = await read(url, max, { fetcher, headers, warned, count: (n) => (bytes += n) });
      if (r.final !== url) requests++;
      return r;
    },
  };
  const finds = [["registry", () => fromRegistry(db, run, today)], ...TOPICS.map((t) => [t, () => fromTopic(db, run, t, today, at)])];
  for (const [k, find] of finds) {
    const last = await db.prepare("SELECT at FROM directory_state WHERE k = ?").bind(k).first();
    if (last && last.at > at - DISCOVER_S) continue;
    try {
      await find();
      await db.prepare("INSERT INTO directory_state (k, at) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET at = excluded.at").bind(k, at).run();
    } catch (e) { console.log(`directory: ${k}: ${e?.message ?? e}`); }
  }
  // the longest untried first; one that keeps failing only once a week
  const rows = await all(db, `SELECT * FROM directory_sources WHERE approved >= 0 AND tried < ? AND (fails < ? OR tried < ?)
    ORDER BY ${HELD}, tried, reviewed DESC LIMIT ?`, at - AGAIN_S, FAILS_MAX, at - 7 * DAY, PER_RUN);
  let done = 0;
  for (const row of rows) {
    if (run.spent()) break;
    await refresh(db, run, row, at, now);
    done++;
  }
  console.log(`directory: ${done} sources read, ${requests} requests`);
  return { enabled: true, sources: done, requests };
}
