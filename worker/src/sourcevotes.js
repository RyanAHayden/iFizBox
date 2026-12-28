// F619: source trust votes (concept K22, option B), kept in the same D1 database as the reviews (binding REVIEWS).
// No accounts: the device is the reviews' anonymous token (X-Review-Token), kept only as a salted hash, so one device
// has one vote per source. A source is named by its place (web/app/core/safe-sources.js placeOf): "<host>" or
// "gh:<user>/<repo>". Nothing about a source is told until MIN_VOTES devices voted on it.
//
//   GET    /votes                  {enabled, min, sources: {<place>: [trust, total]}}: every source with enough votes,
//                                  cached 5 minutes. It is the only read, so looking at a source never names it (the
//                                  app keeps its own vote on the device).
//   POST   /votes?source=<place>   X-Review-Token, {trust: true|false}: cast or change this device's vote
//                                  -> {enabled, min, trust, total}: trust and total are null under MIN_VOTES
//   DELETE /votes?source=<place>   X-Review-Token: take it back -> as POST
//
// Abuse: its own limits, never the reviews'. Each address gets VOTE_WRITES writes a minute (this isolate's memory) and
// VOTE_DAILY a day (D1, as salted hashes kept for a day). A new token costs nothing, so a source also takes at most
// VOTE_DEVICES votes from one network (an IPv4 address, an IPv6 /64), ever: each vote keeps a salted hash of network
// and source together (not linkable across sources), gone when the vote is taken back. So one network stays under
// MIN_VOTES. Changing or taking back a vote is never refused by that cap.
// Without the REVIEWS binding GET answers {enabled: false} and writes 503.
// SPDX-License-Identifier: GPL-3.0-or-later

import { hashOf } from "./reviews.js";
import { rateLimiter } from "./account.js";
import { blockedHost } from "./ssrf.js";

export const MIN_VOTES = 10, VOTE_WRITES = 30, VOTE_DAILY = 200, VOTE_DEVICES = 5;
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;
const HOST = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
const GH = /^gh:[a-z0-9-]{1,39}\/[a-z0-9._-]{0,100}$/;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Review-Token" };
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...CORS, ...extra } });
const fail = (code, error, status = 400) => json({ code, error }, status);

export const isVotesPath = (pathname) => pathname === "/votes" || pathname === "/votes/";

// A public source's place, else false: no private or local host is ever kept or listed.
export function validPlace(place) {
  if (typeof place !== "string" || place.length > 253) return false;
  if (GH.test(place)) return true;
  return HOST.test(place) && !blockedHost(place) && !/\.(local|lan|internal|home|home\.arpa|localdomain|ts\.net|test|invalid|onion)$/.test(place);
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS source_votes (source TEXT NOT NULL, device TEXT NOT NULL, trust INTEGER NOT NULL, net TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (source, device))",
  "CREATE INDEX IF NOT EXISTS source_votes_net ON source_votes (source, net)",
  "CREATE TABLE IF NOT EXISTS source_vote_writes (ip TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS source_vote_writes_ip ON source_vote_writes (ip, at)",
  "CREATE INDEX IF NOT EXISTS source_vote_writes_at ON source_vote_writes (at)", // the day-old rows' cleanup
];
const ready = new WeakMap();
function schema(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready.delete(db); throw e; }));
  return ready.get(db);
}

const memory = rateLimiter({ rate: VOTE_WRITES, writes: VOTE_WRITES });
// One write: false when the address has had its minute's or day's worth.
async function allowVote(db, ip, now) {
  if (!memory.allow(ip, true, now)) return false;
  const day = now - 86400000;
  // checked and written in one statement, so writes arriving together can't all pass one old count
  const [added] = await db.batch([db.prepare(`INSERT INTO source_vote_writes (ip, at) SELECT ?, ?
    WHERE (SELECT COUNT(*) FROM source_vote_writes WHERE ip = ? AND at > ?) < ?`).bind(ip, now, ip, day, VOTE_DAILY),
    db.prepare("DELETE FROM source_vote_writes WHERE at <= ?").bind(day)]);
  return Boolean(added.meta?.changes);
}

// What the per-source cap counts: an IPv4 address, or an IPv6 address's /64 (one line holds countless addresses).
export function network(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

async function one(db, source) {
  const s = await db.prepare("SELECT COUNT(*) AS n, SUM(trust) AS t FROM source_votes WHERE source = ?").bind(source).first();
  const total = Number(s?.n ?? 0), enough = total >= MIN_VOTES;
  return json({ enabled: true, min: MIN_VOTES, trust: enough ? Number(s.t) : null, total: enough ? total : null });
}

export async function sourceVotes(req, env = {}, { now = Date.now() } = {}) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const u = new URL(req.url);
  const source = u.searchParams.get("source");
  const db = env.REVIEWS;
  if (req.method === "GET" && source === null) {
    if (!db?.prepare) return json({ enabled: false, min: MIN_VOTES, sources: {} });
    await schema(db);
    const { results = [] } = await db.prepare("SELECT source, COUNT(*) AS n, SUM(trust) AS t FROM source_votes GROUP BY source HAVING COUNT(*) >= ?")
      .bind(MIN_VOTES).all();
    const sources = {};
    for (const r of results) sources[r.source] = [Number(r.t), Number(r.n)];
    return json({ enabled: true, min: MIN_VOTES, sources }, 200, { "Cache-Control": "public, max-age=300" });
  }
  if (!validPlace(source)) return fail("bad_request", "Send /votes?source=<host or gh:user/repo>.", 404);
  if (req.method !== "POST" && req.method !== "DELETE") return fail("bad_request", "Not a votes route.", 405);
  if (!db?.prepare) return fail("unavailable", "This server keeps no votes.", 503);
  await schema(db);
  const salt = env.REVIEWS_SALT ?? "";
  const raw = req.headers.get("X-Review-Token");
  if (!raw || !TOKEN.test(raw)) return fail("bad_token", "Send this device's X-Review-Token (32 to 128 letters, digits, - or _).");
  const device = await hashOf("device", raw, salt);

  let trust = null;
  if (req.method === "POST") {
    try {
      const text = await req.text();
      if (text.length <= 256) trust = JSON.parse(text)?.trust;
    } catch { /* refused below */ }
    if (typeof trust !== "boolean") return fail("bad_request", "Send JSON: {trust: true|false}.");
  }
  const address = req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0].trim() ?? "unknown";
  if (!(await allowVote(db, await hashOf("ip", address, salt), now))) return fail("rate_limited", "Too many votes from here. Try again later.", 429);
  if (req.method === "DELETE") await db.prepare("DELETE FROM source_votes WHERE source = ? AND device = ?").bind(source, device).run();
  else {
    const net = await hashOf("net", `${source} ${network(address)}`, salt);
    // the cap is checked in the insert itself; a device that voted here already only changes its vote
    const r = await db.prepare(`INSERT INTO source_votes (source, device, trust, net, at) SELECT ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM source_votes WHERE source = ? AND device = ?)
      OR (SELECT COUNT(*) FROM source_votes WHERE source = ? AND net = ?) < ?
      ON CONFLICT (source, device) DO UPDATE SET trust = excluded.trust, at = excluded.at`)
      .bind(source, device, trust ? 1 : 0, net, now, source, device, source, net, VOTE_DEVICES).run();
    if (!r.meta?.changes) return fail("rate_limited", "This source has enough votes from your network.", 429);
  }
  return one(db, source);
}
