// F669a: the Owner Page for Find Sources: the server's owner signs in and browses the Source Directory
// (src/directory.js, same D1 database). A plain page, not part of the website's app; no accounts.
//
//   GET  /admin/sources                 the sign-in form, or once signed in: Waiting, Reported, Listed and Refused
//   POST /admin/sources  password=…     signs in (303 back, with the cookie)
//   POST /admin/sources  action=approve|refuse|clear & key=<key>   F669b: decides on one source (signed in; 303 back)
//   GET  /admin/sources/apps?key=<key>  one source's apps (the newest APPS_MAX, what the database keeps)
//
// A POST is taken only from this site's own page (its Origin, and Sec-Fetch-Site where sent), besides the cookie being
// SameSite=Strict.
//
// The password is the secret DIRECTORY_ADMIN: without it (or without DIRECTORY) every one of these is a 404. It is
// read only from a POSTed form, never from a URL, and never logged. The sign-in is a cookie holding its own end time,
// signed with the password, so a new password signs everyone out. Each address (an IPv4 one, an IPv6 /64) gets
// TRIES_MAX wrong passwords in TRIES_WINDOW_MS, counted in D1 so the count holds across isolates.
// SPDX-License-Identifier: GPL-3.0-or-later
import { inputHost } from "../../web/app/core/warnings.js";
import { NAME } from "../../web/app/brand.js";
import { gate, schema, LISTED_MAX } from "./directory.js";
import { addressOf } from "./limits.js";
import { network } from "./sourcevotes.js";
import { hashOf } from "./reviews.js";

export const DIRECTORY_ADMIN_PATH = "/admin/sources";
const APPS_PATH = `${DIRECTORY_ADMIN_PATH}/apps`;
export const isDirectoryAdminPath = (p) => p === DIRECTORY_ADMIN_PATH || p.startsWith(DIRECTORY_ADMIN_PATH + "/");

export const TRIES_MAX = 5, TRIES_WINDOW_MS = 15 * 60000, SIGNED_IN_S = 7 * 86400;
const COOKIE = "__Secure-owner", BODY_MAX = 4096, SHOWN_MAX = 2000; // a key is an address: up to 1000, then form-encoded

const TRIES_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS directory_admin_tries (ip TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS directory_admin_tries_ip ON directory_admin_tries (ip, at)",
];

// ---- the password and the cookie ---------------------------------------------------------------------------------

const bytesOf = (s) => new TextEncoder().encode(s);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

// Whether two strings are equal, in a time that says nothing about where they differ: their digests are compared, all
// of both.
export async function sameSecret(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytesOf(s)))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function sign(password, end) {
  const key = await crypto.subtle.importKey("raw", bytesOf(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, bytesOf(`directory-admin:${end}`)));
}

async function signedIn(req, password, now) {
  for (const part of (req.headers.get("Cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (part.slice(0, at).trim() !== COOKIE) continue;
    const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(part.slice(at + 1).trim());
    if (m && Number(m[1]) * 1000 > now && (await sameSecret(m[2], await sign(password, m[1])))) return true;
  }
  return false;
}

// ---- the page ----------------------------------------------------------------------------------------------------

// Everything a source (or a visitor) says goes through here, in text and in attributes.
const esc = (v) => String(v ?? "").replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `:root{color-scheme:light dark;--line:#8884;--dim:#777}
body{margin:0 auto;max-width:46rem;padding:12px max(12px,env(safe-area-inset-right)) 48px max(12px,env(safe-area-inset-left));font:16px/1.4 -apple-system,system-ui,sans-serif;overflow-wrap:anywhere}
h1{font-size:22px;margin:8px 0}h2{font-size:18px;margin:28px 0 4px}
a{color:#06c}@media (prefers-color-scheme:dark){a{color:#6af}}
nav a{display:inline-block;padding:10px 14px 10px 0}
ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--line);padding:10px 0}
li b,li span,li>a{display:block}li span,p.none{color:var(--dim);font-size:14px}li>a.url{font-size:14px}
li>a.apps{padding:8px 0 0;font-weight:600}
input,button{font:inherit;box-sizing:border-box;width:100%;min-height:44px;margin:6px 0;padding:8px 12px;border:1px solid var(--line);border-radius:8px}
button{background:#06c;color:#fff;border:0}p.bad{color:#c22}
.acts{display:flex;gap:8px;margin-top:4px}.acts button{flex:1;min-width:0}button.refuse{background:#c22}button.clear{background:transparent;color:inherit;border:1px solid var(--line)}`;

function page(title, body, status = 200, headers = {}) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><style nonce="${nonce}">${STYLE}</style></head><body>${body}</body></html>\n`, { status, headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin", ...headers } });
}
const message = (text, status, headers) => page(text, `<p>${esc(text)}</p>`, status, headers);
const missing = () => new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
const form = (error, status = 200, headers) => page(`${NAME} sources`, `<h1>${esc(NAME)} sources</h1>
${error ? `<p class="bad">${esc(error)}</p>` : ""}<form method="post" action="${DIRECTORY_ADMIN_PATH}">
<label for="password">Password</label><input type="password" id="password" name="password" autocomplete="current-password" required>
<button type="submit">Sign In</button></form>`, status, headers);
const moved = (to, headers = {}) => new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", ...headers } });

// ---- the lists ---------------------------------------------------------------------------------------------------

const apps = (n) => `${n} ${n === 1 ? "app" : "apps"}`;
const REASONS = { malware: "Malware", broken: "Does not work" };

const BUTTONS = [["approve", "Approve"], ["refuse", "Refuse"], ["clear", "Clear Reports"]];

// F669b: the decisions that would change something for this source; `section` is where to come back to.
function actions(s, section) {
  const shown = BUTTONS.filter(([action]) => s.can[action]);
  return shown.length ? `<form class="acts" method="post" action="${DIRECTORY_ADMIN_PATH}"><input type="hidden" name="key" value="${esc(s.key)}"><input type="hidden" name="from" value="${section}">
${shown.map(([action, label]) => `<button type="submit" class="${action}" name="action" value="${action}">${label}</button>`).join("")}</form>` : "";
}

function entry(s, section) {
  const facts = [s.read ? apps(s.count) : "Not read yet", s.via === "user" ? "Submitted" : s.via, `Added ${s.first}`, s.note].filter(Boolean);
  const url = /^https?:\/\//i.test(s.url)
    ? `<a class="url" href="${esc(s.url)}" rel="noreferrer noopener">${esc(s.url)}</a>` : `<span>${esc(s.url)}</span>`;
  return `<li><b>${esc(s.name)}</b>${url}<span>${facts.map(esc).join(" · ")}</span>
${s.reports ? `<span>Reports: ${s.reports.map(([reason, n]) => `${esc(REASONS[reason] ?? reason)} ${n}`).join(", ")}</span>` : ""}
${s.read ? `<a class="apps" href="${APPS_PATH}?key=${esc(encodeURIComponent(s.key))}">Browse Apps</a>` : ""}
${actions(s, section)}</li>`;
}

// The rows worth showing: every read source, and every refused one. The apps stay in the database: the list takes
// only each source's name and count from them.
async function sources(env) {
  const db = env.DIRECTORY;
  const { listed, refused, warned } = await gate(env);
  const { results: rows = [] } = await db.prepare(`SELECT key, url, place, via, reviewed, approved, first, data IS NOT NULL AS read,
    json_extract(data, '$.name') AS name, json_extract(data, '$.count') AS count, json_extract(data, '$.final') AS final
    FROM directory_sources WHERE data IS NOT NULL OR approved < 0 ORDER BY approved, via != 'user', first DESC, key LIMIT ?`).bind(SHOWN_MAX).all();
  const { results: reports = [] } = await db.prepare("SELECT source, reason, COUNT(*) AS n FROM directory_reports GROUP BY source, reason ORDER BY n DESC, reason").all();
  const by = new Map();
  for (const r of reports) by.set(r.source, [...(by.get(r.source) ?? []), [r.reason, Number(r.n)]]);
  const out = { waiting: [], reported: [], listed: [], refused: [] };
  for (const row of rows) {
    const s = { ...row, name: row.name || inputHost(row.url) || row.url, count: Number(row.count) || 0, reports: by.get(row.key) };
    const piracy = warned(row.url) || Boolean(row.final && warned(row.final));
    const no = row.approved < 0 || refused.has(row.place);
    // a warned source can't be approved, so it isn't waiting for anyone
    const shown = !no && !piracy && listed(row, row.final);
    s.can = { approve: !piracy && !shown, refuse: !piracy && !no, clear: Boolean(s.reports) };
    if (no || piracy) out.refused.push({ ...s, note: piracy ? "On the piracy list" : "" });
    else if (shown) out.listed.push(s);
    else out.waiting.push(s);
    if (s.reports) out.reported.push(s);
  }
  const total = (s) => s.reports.reduce((n, [, k]) => n + k, 0);
  out.reported.sort((a, b) => total(b) - total(a));
  return out;
}

const SECTIONS = [["waiting", "Waiting"], ["reported", "Reported"], ["listed", "Listed"], ["refused", "Refused"]];

async function overview(env) {
  const all = await sources(env);
  return page(`${NAME} sources`, `<h1>${esc(NAME)} sources</h1>
<p class="none">Find Sources shows a change within 30 minutes.</p>
<nav>${SECTIONS.map(([k, title]) => `<a href="#${k}">${title} ${all[k].length}</a>`).join("")}</nav>
${SECTIONS.map(([k, title]) => `<h2 id="${k}">${title} (${all[k].length})</h2>
${k === "listed" && all[k].length > LISTED_MAX ? `<p class="none">Find Sources shows only the ${LISTED_MAX} most recently updated of these.</p>\n` : ""}${all[k].length ? `<ul>${all[k].map((s) => entry(s, k)).join("\n")}</ul>` : `<p class="none">None</p>`}`).join("\n")}`);
}

async function browse(env, key) {
  const row = await env.DIRECTORY.prepare("SELECT url, data FROM directory_sources WHERE key = ?").bind(key).first();
  let s;
  try { s = JSON.parse(row?.data); } catch { s = null; }
  if (!s) return message("No such source.", 404);
  const name = s.name || inputHost(row.url) || row.url;
  return page(name, `<nav><a href="${DIRECTORY_ADMIN_PATH}">&larr; All Sources</a></nav><h1>${esc(name)}</h1>
<p class="none">${esc(row.url)}<br>${s.count > s.apps.length ? `The newest ${s.apps.length} of ${apps(Number(s.count))}` : apps(s.apps.length)}</p>
<ul>${s.apps.map((a) => `<li><b>${esc(a.n)}</b><span>${[a.d, a.b, a.t].filter(Boolean).map(esc).join(" · ")}</span></li>`).join("\n")}</ul>`);
}

// ---- signing in --------------------------------------------------------------------------------------------------

// The POSTed fields; none when the body is too big.
async function fieldsOf(req) {
  if (Number(req.headers.get("content-length") || 0) > BODY_MAX) return new URLSearchParams();
  const body = await req.text();
  return new URLSearchParams(body.length <= BODY_MAX ? body : "");
}

async function signIn(req, env, password, given, now) {
  const db = env.DIRECTORY;
  const ip = await hashOf("ip", network(addressOf(req)), env.REVIEWS_SALT ?? "");
  const since = now - TRIES_WINDOW_MS;
  // every try is written down before it is looked at, in one statement, so tries sent at once can't pass an old count
  const [, added] = await db.batch([db.prepare("DELETE FROM directory_admin_tries WHERE at <= ?").bind(since),
    db.prepare(`INSERT INTO directory_admin_tries (ip, at) SELECT ?, ?
      WHERE (SELECT COUNT(*) FROM directory_admin_tries WHERE ip = ? AND at > ?) < ?`).bind(ip, now, ip, since, TRIES_MAX)]);
  if (!added.meta?.changes) {
    return form("Too many wrong tries from here. Try again in 15 minutes.", 429, { "Retry-After": String(TRIES_WINDOW_MS / 1000) });
  }
  if (!(await sameSecret(given, password))) return form("Wrong password.", 401);
  await db.prepare("DELETE FROM directory_admin_tries WHERE ip = ?").bind(ip).run(); // only wrong tries count
  const end = Math.floor(now / 1000) + SIGNED_IN_S;
  return moved(DIRECTORY_ADMIN_PATH, { "Set-Cookie": `${COOKIE}=${end}.${await sign(password, end)}; Path=${DIRECTORY_ADMIN_PATH}; Max-Age=${SIGNED_IN_S}; Secure; HttpOnly; SameSite=Strict` });
}

// ---- deciding ----------------------------------------------------------------------------------------------------

async function decide(env, fields) {
  const db = env.DIRECTORY, action = fields.get("action"), key = fields.get("key") ?? "";
  if (!BUTTONS.some(([a]) => a === action)) return message("Not allowed.", 400);
  const row = await db.prepare("SELECT place FROM directory_sources WHERE key = ?").bind(key).first();
  if (!row) return message("No such source.", 404);
  if (action === "clear") await db.prepare("DELETE FROM directory_reports WHERE source = ?").bind(key).run();
  else if (action === "refuse") await db.prepare("UPDATE directory_sources SET approved = -1 WHERE key = ?").bind(key).run();
  else {
    // a refusal holds for its whole place (gate), so approving lifts the other addresses' refusals too
    await db.batch([db.prepare("UPDATE directory_sources SET approved = 1 WHERE key = ?").bind(key),
      db.prepare("UPDATE directory_sources SET approved = 0 WHERE place = ? AND approved < 0").bind(row.place)]);
  }
  const from = SECTIONS.find(([k]) => k === fields.get("from"));
  return moved(`${DIRECTORY_ADMIN_PATH}${from ? `#${from[0]}` : ""}`);
}

// Whether a POST comes from this site's own page. Browsers send Origin with every POST ("null" when they hide it).
function ownPage(req, u) {
  const site = req.headers.get("Sec-Fetch-Site");
  return req.headers.get("Origin") === u.origin && (site === null || site === "same-origin");
}

const ready = new WeakMap();
function tries(db) {
  if (!ready.has(db)) ready.set(db, db.batch(TRIES_SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; }));
  return ready.get(db);
}

export async function directoryAdmin(req, env = {}, { now = Date.now() } = {}) {
  const password = env.DIRECTORY_ADMIN;
  if (!password || !env.DIRECTORY) return missing();
  const u = new URL(req.url);
  // the password and the cookie only over https (http on this machine itself: a local test)
  if (u.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) {
    if (req.method !== "GET" && req.method !== "HEAD") return message("Use https.", 403);
    return new Response(null, { status: 301, headers: { Location: `https://${u.host}${u.pathname}`, "Cache-Control": "no-store" } });
  }
  const path = u.pathname.replace(/\/$/, "");
  if (path !== DIRECTORY_ADMIN_PATH && path !== APPS_PATH) return missing();
  const get = req.method === "GET" || req.method === "HEAD";
  if (!get && !(req.method === "POST" && path === DIRECTORY_ADMIN_PATH)) return message("Not allowed.", 405, { Allow: "GET, POST" });
  if (!get && !ownPage(req, u)) return message("Only this site's own page can send that.", 403);
  try {
    await schema(env.DIRECTORY);
    await tries(env.DIRECTORY);
    if (!get) {
      const fields = await fieldsOf(req);
      if (!fields.has("action")) return await signIn(req, env, password, fields.get("password") ?? "", now);
      if (!(await signedIn(req, password, now))) return form("Sign in again.", 401);
      return await decide(env, fields);
    }
    if (!(await signedIn(req, password, now))) return path === APPS_PATH ? moved(DIRECTORY_ADMIN_PATH) : form("");
    return await (path === APPS_PATH ? browse(env, u.searchParams.get("key") ?? "") : overview(env));
  } catch (e) {
    console.log(`directory admin: ${e?.message ?? e}`);
    return message("The server couldn't do that. Try again later.", 503);
  }
}
