// The same server as the Cloudflare Worker (src/index.js), on any machine with Node 22: the website (web/app/),
// /api/fetch, /api/applookup, /api/ipainfo and /sign/*. For people who'd rather run it on their own PC or in Docker than on Cloudflare.
//   node worker/node.mjs            PORT (8787), HOST (0.0.0.0), WEB (../web/app), HOST_IDS, TTL as in wrangler.toml
//   F187: reviews (/reviews/*) in SQLite at REVIEWS_DB (reviews.db, "off" for none); REVIEWS_ADMIN, REVIEWS_SALT,
//   REVIEW_DAILY, REPORT_HIDE as the Worker's. F312: FETCH_RATE, HOST_RATE, UPLOAD_RATE as the Worker's (src/limits.js).
//   B538: APPLE_RELAY=1 turns on the free Apple ID relay (/apple/*, with the anisette WebSocket); APPLE_CA as below.
//   TRUST_PROXY=1: take the host from X-Forwarded-Host (only behind a proxy that sets it).
// iOS takes the install manifest only over HTTPS with a trusted certificate: put it behind Tailscale
// (`tailscale serve --bg 8787`), a Cloudflare Tunnel or Caddy with a domain (worker/README.md).
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./src/index.js";
import { guardedFetch } from "./src/ssrf-node.js";
import { relayOn, relayTarget } from "./src/apple-relay.js";
import tls from "node:tls";

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(process.env.WEB ?? join(here, "../web/app"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json",
  ".ico": "image/x-icon", ".woff2": "font/woff2" };

// KV in memory, with expiry: held updates are minutes-long, so a restart losing them is fine.
const kv = new Map();
// A stored value in the type KV's get hands back: "text" (the default), "json", "arrayBuffer" or "stream" (a fresh
// ReadableStream each read: /sign/up/<t>/app.ipa pipes its parts, and a raw ArrayBuffer there answered nothing).
const bytes = (v) => (typeof v === "string" ? new TextEncoder().encode(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v));
function as(v, type = "text") {
  if (v === null) return null;
  if (type === "stream") return new Blob([bytes(v)]).stream();
  if (type === "arrayBuffer") return typeof v === "string" || ArrayBuffer.isView(v) ? bytes(v).slice().buffer : v;
  const s = typeof v === "string" ? v : new TextDecoder().decode(bytes(v));
  return type === "json" ? JSON.parse(s) : s;
}
const HOSTED = {
  async put(k, v, o = {}) { kv.set(k, { v, m: o.metadata ?? null, until: o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : Infinity }); }, // F97: accounts have no TTL
  live(k) { const e = kv.get(k); if (e && e.until < Date.now()) { kv.delete(k); return null; } return e ?? null; },
  async get(k, o = {}) { return as(this.live(k)?.v ?? null, typeof o === "string" ? o : o.type); },
  async getWithMetadata(k, o = {}) { const e = this.live(k); return { value: as(e?.v ?? null, typeof o === "string" ? o : o.type), metadata: e?.m ?? null }; },
  async delete(k) { kv.delete(k); }, // F97: Delete Account
};
setInterval(() => { for (const k of kv.keys()) HOSTED.live(k); }, 60_000).unref();

// Static files as Workers static assets would serve them: revalidated every load, index.html for app routes.
const ASSETS = {
  async fetch(req) {
    const path = normalize(decodeURIComponent(new URL(req.url).pathname)).replace(/^(\.\.[/\\])+/, "");
    let file = join(WEB, path);
    if (file !== WEB && !file.startsWith(WEB + sep)) return new Response("Not found", { status: 404 });
    try { if ((await stat(file)).isDirectory()) file = join(file, "index.html"); } catch { file = join(WEB, "index.html"); }
    try {
      return new Response(await readFile(file), { headers: { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=0, must-revalidate" } });
    } catch { return new Response("Not found", { status: 404 }); }
  },
};

// F161: /api/applookup's day-long cache (and F160's /api/ipainfo's 30 days), as Cloudflare's edge cache keeps it (caches.default isn't in Node).
const looked = new Map();
const LOOKUP_CACHE = {
  async match(req) { const e = looked.get(req.url); if (!e || e.until < Date.now()) { looked.delete(req.url); return undefined; } return new Response(e.body, e.init); },
  async put(req, res) {
    const ttl = Number(/max-age=(\d+)/.exec(res.headers.get("Cache-Control") ?? "")?.[1] ?? 0);
    if (ttl > 0) looked.set(req.url, { body: await res.text(), init: { status: res.status, headers: Object.fromEntries(res.headers) }, until: Date.now() + ttl * 1000 });
  },
};
setInterval(() => { const now = Date.now(); for (const [k, e] of looked) if (e.until < now) looked.delete(k); }, 3_600_000).unref();

// B190: every fetch the proxy routes make (/api/fetch, /api/ipainfo, /api/applookup, /api/appreviews) goes through
// the SSRF guard Cloudflare gives the Worker for free: hosts resolved and checked, redirects followed by hand.
// B538: Node's CA list lacks Apple's root, so gsa.apple.com failed SELF_SIGNED_CERT_IN_CHAIN: worker/apple-root-ca.pem
// (Apple Root CA, apple.com/certificateauthority) is trusted for Apple's own hosts only, besides Node's list there.
// APPLE_CA=<file> uses another bundle; APPLE_CA=off none (then Node's own list, plus NODE_EXTRA_CA_CERTS).
const appleCa = await (async () => {
  if (process.env.APPLE_CA === "off") return undefined;
  try { return [...tls.rootCertificates, await readFile(process.env.APPLE_CA || join(here, "apple-root-ca.pem"), "utf8")]; }
  catch (e) { console.warn(`Apple Root CA not loaded: ${e?.message ?? e}`); return undefined; }
})();
const caFor = (h) => (/(^|\.)apple\.com$/.test(h) ? appleCa : undefined);
// RELAY_FETCH: only the Apple relay (/apple/*) uses the fetch that trusts that root; /api/fetch and the lookups keep Node's list
const env = { FETCH: guardedFetch(), RELAY_FETCH: guardedFetch({ caFor }), HOSTED, ASSETS, LOOKUP_CACHE, HOST_IDS: process.env.HOST_IDS ?? "*", TTL: process.env.TTL ?? "600", MAX_UPLOAD_MB: process.env.MAX_UPLOAD_MB };
// F312: the Worker's per-address limits (src/limits.js), counted in memory; FETCH_RATE, HOST_RATE, UPLOAD_RATE as its [vars].
for (const k of ["FETCH_RATE", "HOST_RATE", "UPLOAD_RATE", "APPLE_RELAY"]) if (process.env[k] !== undefined) env[k] = process.env[k];

// F312: the address every limit counts, as CF-Connecting-IP (a visitor's own copy of that header is dropped, or it
// could pick its own bucket): the socket's, or, from a proxy on this machine (tailscale serve, Caddy, a Cloudflare
// Tunnel's cloudflared), the X-Forwarded-For entry that proxy added (the last one).
function clientAddress(remote, headers) {
  const local = /^(::1|127\.|::ffff:127\.)/.test(remote ?? "");
  const xff = String(headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return local && xff.length ? xff[xff.length - 1] : (remote ?? "?");
}

// F187: F182's reviews in a SQLite file (node:sqlite, Node 22.5+) with D1's API, kept across restarts. Without
// node:sqlite, or with REVIEWS_DB=off, /reviews/* answers as a Worker with no D1 binding does.
const REVIEWS_DB = process.env.REVIEWS_DB || "reviews.db";
if (REVIEWS_DB !== "off") {
  try {
    const { d1 } = await import("./src/d1-sqlite.js");
    env.REVIEWS = d1(REVIEWS_DB);
    for (const k of ["REVIEWS_ADMIN", "REVIEWS_SALT", "REVIEW_DAILY", "REPORT_HIDE"]) if (process.env[k]) env[k] = process.env[k];
  } catch (e) { console.warn(`reviews off: ${e?.message ?? e}`); }
}
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const server = http.createServer(async (inc, out) => {
  try {
    const proto = inc.headers["x-forwarded-proto"] ?? "http";
    // X-Forwarded-Host only from a proxy you put in front (TRUST_PROXY=1): otherwise any visitor could name the host
    // the install manifests and the repo page point at; tailscale serve, cloudflared and Caddy pass Host through
    const host = (TRUST_PROXY && inc.headers["x-forwarded-host"]) || inc.headers.host;
    const url = `${proto}://${host}${inc.url}`;
    const body = ["GET", "HEAD"].includes(inc.method) ? undefined : inc;
    const headers = { ...inc.headers, "cf-connecting-ip": clientAddress(inc.socket.remoteAddress, inc.headers) };
    const req = new Request(url, { method: inc.method, headers, body, duplex: "half" });
    const res = await worker.fetch(req, env);
    out.writeHead(res.status, Object.fromEntries(res.headers));
    if (res.body && inc.method !== "HEAD") for await (const chunk of res.body) out.write(chunk);
    out.end();
  } catch (e) {
    // F257: a body that broke off after its headers went (an upstream IPA cut short): end this answer short, as
    // Cloudflare does, so the website resumes it with Range; writing headers again threw and took the server down
    if (out.headersSent) { out.destroy(); return; }
    out.writeHead(500, { "Content-Type": "text/plain" }); out.end(String(e?.message ?? e));
  }
});
// B538: the anisette WebSocket (/apple/<anisette host>/v3/provisioning_session), which the Worker holds in
// src/apple-relay.js. Here the upgrade is forwarded as bytes over TLS, only to ANISETTE_HOSTS and only that path
// (relayTarget with ws), only with APPLE_RELAY on and from this site's own pages.
server.on("upgrade", (inc, socket, head) => {
  const refuse = (status, text) => { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
  socket.on("error", () => socket.destroy());
  if (!relayOn(env)) return refuse(404, "Not Found");
  let target = null;
  try { target = new URL(inc.url, "http://relay.invalid"); } catch { return refuse(400, "Bad Request"); }
  const origin = inc.headers.origin;
  if (origin) { let same = false; try { same = new URL(origin).host === ((TRUST_PROXY && inc.headers["x-forwarded-host"]) || inc.headers.host); } catch { /* bad Origin */ } if (!same) return refuse(403, "Forbidden"); }
  if (inc.method !== "GET" || String(inc.headers.upgrade ?? "").toLowerCase() !== "websocket" || !inc.headers["sec-websocket-key"]) return refuse(400, "Bad Request");
  target = relayTarget(target, { ws: true });
  if (!target) return refuse(403, "Forbidden");
  const up = tls.connect({ host: target.hostname, port: 443, servername: target.hostname });
  const end = () => { socket.destroy(); up.destroy(); };
  up.setTimeout(20000, end);
  up.on("error", () => { if (socket.writable) refuse(502, "Bad Gateway"); up.destroy(); });
  up.on("close", () => socket.end());
  socket.on("close", () => up.destroy());
  up.on("secureConnect", () => {
    up.setTimeout(0);
    up.write(`GET ${target.pathname}${target.search} HTTP/1.1\r\nHost: ${target.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${inc.headers["sec-websocket-key"]}\r\nSec-WebSocket-Version: ${inc.headers["sec-websocket-version"] ?? "13"}\r\n\r\n`);
    if (head?.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  });
});
const port = Number(process.env.PORT ?? 8787);
server.listen(port, process.env.HOST ?? "0.0.0.0", () => console.log(`ifizbox: http://${process.env.HOST ?? "0.0.0.0"}:${server.address().port} (web:${WEB}${env.REVIEWS ? `, reviews: ${REVIEWS_DB}` : ""})`));
