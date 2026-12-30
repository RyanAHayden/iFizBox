// F648j: Find Sources' Submit and Report, the two writes beside the list (src/directory.js, same D1 database).
//
//   POST /api/directory/submit {url}          a link someone offers: read here with the list's limits (public address,
//                                             SOURCE_MAX, piracy list) and held, unlisted, until a person approves it
//                                             -> {status: "held", name, count} | {status: "waiting", name} (already
//                                             here, not listed yet) | {status: "listed", name}
//   POST /api/directory/report {url, reason}  "malware" | "broken" on a listed source -> {ok}. One report a network; at
//                                             FLAG_REPORTS of them the list carries `flag` (the top reason). Never
//                                             hides or blocks a source.
//   A refusal is {code, error}: "refused" (the link can't be listed), "rate_limited", "bad_request", "unavailable".
//
// Each address (an IPv4 one, an IPv6 /64) gets a few writes a minute (this isolate's memory) and a day (D1, as salted
// hashes kept for a day).
// SPDX-License-Identifier: GPL-3.0-or-later
import { hashOf } from "./reviews.js";
import { rateLimiter } from "./account.js";
import { network } from "./sourcevotes.js";

export const SUBMIT_PATH = "/api/directory/submit", REPORT_PATH = "/api/directory/report";
export const LIMITS = { submit: { minute: 5, day: 20 }, report: { minute: 10, day: 50 } };
export const HELD_MAX = 300, FLAG_REPORTS = 10;
export const REPORT_REASONS = ["malware", "broken"];
const BODY_MAX = 2048;

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS directory_writes (ip TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS directory_writes_ip ON directory_writes (ip, kind, at)",
  "CREATE INDEX IF NOT EXISTS directory_writes_at ON directory_writes (at)",
  "CREATE TABLE IF NOT EXISTS directory_reports (source TEXT NOT NULL, net TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (source, net))",
];

const memory = Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, rateLimiter({ rate: l.minute, writes: l.minute })]));

// One write of `kind`: false when the address has had its minute's or day's worth.
export async function allowWrite(db, env, req, kind, now) {
  const address = network(req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0].trim() ?? "unknown");
  const ip = await hashOf("ip", address, env.REVIEWS_SALT ?? "");
  if (!memory[kind].allow(ip, true, now)) return false;
  const day = now - 86400000;
  // checked and written in one statement, so writes arriving together can't all pass one old count
  const [added] = await db.batch([db.prepare(`INSERT INTO directory_writes (ip, kind, at) SELECT ?, ?, ?
    WHERE (SELECT COUNT(*) FROM directory_writes WHERE ip = ? AND kind = ? AND at > ?) < ?`).bind(ip, kind, now, ip, kind, day, LIMITS[kind].day),
    db.prepare("DELETE FROM directory_writes WHERE at <= ?").bind(day)]);
  return Boolean(added.meta?.changes);
}

// The JSON body, or null when it isn't a small object.
export async function bodyOf(req) {
  if (Number(req.headers.get("content-length") || 0) > BODY_MAX) return null;
  try {
    const text = await req.text();
    const v = text.length <= BODY_MAX ? JSON.parse(text) : null;
    return v && typeof v === "object" ? v : null;
  } catch { return null; }
}

// Records one network's report of the listed source `key`; a second one from it replaces the reason.
export async function keepReport(db, env, req, key, reason, now) {
  const address = network(req.headers.get("CF-Connecting-IP") ?? req.headers.get("X-Forwarded-For")?.split(",")[0].trim() ?? "unknown");
  const net = await hashOf("net", `${key} ${address}`, env.REVIEWS_SALT ?? "");
  await db.prepare(`INSERT INTO directory_reports (source, net, reason, at) VALUES (?, ?, ?, ?)
    ON CONFLICT (source, net) DO UPDATE SET reason = excluded.reason, at = excluded.at`).bind(key, net, reason, now).run();
}

// {<source key>: reason} for every source with FLAG_REPORTS reports or more.
export async function flags(db) {
  const { results = [] } = await db.prepare(`SELECT source, COUNT(*) AS n, SUM(reason = 'malware') AS bad FROM directory_reports
    GROUP BY source HAVING COUNT(*) >= ?`).bind(FLAG_REPORTS).all();
  return new Map(results.map((r) => [r.source, Number(r.bad) * 2 >= Number(r.n) ? "malware" : "broken"]));
}
