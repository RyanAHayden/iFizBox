// F619: source trust votes (src/sourcevotes.js) against Node's SQLite with D1's API. The gate runs every worker/test*.mjs.
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { sourceVotes, isVotesPath, validPlace, network, MIN_VOTES,VOTE_DEVICES, VOTE_WRITES } from "./src/sourcevotes.js";
import { d1 } from "./src/d1-sqlite.js";
import w from "./src/index.js";

const env = { REVIEWS: d1() };
const tok = (i) => String(i).padStart(32, "t");
let ipN = 0;
const now = Date.now();
const call = async (source, { method = "GET", token, trust, body, ip = `198.51.100.${++ipN % 250}`, e = env, at = now } = {}) => {
  const headers = { "CF-Connecting-IP": ip };
  if (token) headers["X-Review-Token"] = token;
  const url = "https://ifizbox.example/votes" + (source === null ? "" : `?source=${encodeURIComponent(source)}`);
  const r = await sourceVotes(new Request(url, { method, headers, body: body ?? (trust === undefined ? undefined : JSON.stringify({ trust })) }), e, { now: at });
  return { status: r.status, body: await r.json(), cache: r.headers.get("Cache-Control") };
};

assert.ok(isVotesPath("/votes") && !isVotesPath("/reviews"));
for (const ok of ["repo.example.com", "apt.thebigboss.org", "gh:dayanch96/ytmusicultimate", "gh:someone/"]) assert.ok(validPlace(ok), ok);
for (const bad of ["localhost", "192.168.1.4", "10.0.0.2", "nas.local", "box.lan", "desk.tail1234.ts.net", "router", "https://x.com/", "", null]) {
  assert.ok(!validPlace(bad), String(bad));
}

// no binding: off
assert.deepEqual((await call(null, { e: {} })).body, { enabled: false, min: MIN_VOTES, sources: {} });
assert.equal((await call("a.example.com", { method: "POST", token: tok(1), trust: true, e: {} })).status, 503);

// needs a token, a boolean and a public source
assert.equal((await call("a.example.com", { method: "POST", trust: true })).status, 400);
assert.equal((await call("a.example.com", { method: "POST", token: tok(1), body: "{\"trust\":1}" })).status, 400);
assert.equal((await call("192.168.0.2", { method: "POST", token: tok(1), trust: true })).status, 404);

// nothing is told under MIN_VOTES
let r = await call("a.example.com", { method: "POST", token: tok(1), trust: true });
assert.deepEqual(r.body, { enabled: true, min: MIN_VOTES, trust: null, total: null });
assert.equal((await call("a.example.com")).status, 405, "one source is never read on its own");
for (let i = 2; i < MIN_VOTES; i++) await call("a.example.com", { method: "POST", token: tok(i), trust: i > 3 });
assert.deepEqual((await call(null)).body.sources, {});
// the tenth vote shows it
r = await call("a.example.com", { method: "POST", token: tok(MIN_VOTES), trust: true });
assert.deepEqual([r.body.trust, r.body.total], [MIN_VOTES - 2, MIN_VOTES]);
let all = await call(null);
assert.deepEqual(all.body.sources, { "a.example.com": [8, 10] });
assert.match(all.cache, /max-age=300/);

// one vote per device: changing it replaces it, deleting it takes it back
r = await call("a.example.com", { method: "POST", token: tok(2), trust: true });
assert.deepEqual([r.body.trust, r.body.total], [9, 10]);
r = await call("a.example.com", { method: "DELETE", token: tok(2) });
assert.deepEqual(r.body, { enabled: true, min: MIN_VOTES, trust: null, total: null });

// one network: at most VOTE_DEVICES votes a source, ever, so it can't reach MIN_VOTES alone
assert.ok(VOTE_DEVICES < MIN_VOTES);
const one = { ip: "203.0.113.5", method: "POST", trust: false };
for (let i = 0; i < VOTE_DEVICES; i++) assert.equal((await call("b.example.com", { ...one, token: tok(100 + i) })).status, 200);
assert.equal((await call("b.example.com", { ...one, token: tok(199) })).status, 429);
assert.equal((await call("b.example.com", { ...one, token: tok(199), at: now + 10 * 86400000 })).status, 429, "not after days either");
assert.equal((await call("b.example.com", { ...one, token: tok(100), trust: true })).status, 200, "its own vote still changes");
assert.equal((await call("b.example.com", { ...one, token: tok(101), method: "DELETE" })).status, 200, "and is taken back");
assert.equal((await call("b.example.com", { ...one, token: tok(199) })).status, 200, "which makes room");
assert.equal((await call("c.example.com", { ...one, token: tok(199) })).status, 200);
// an IPv6 /64 is one network
assert.equal(network("2001:db8:1:2::9"), network("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd"));
assert.notEqual(network("2001:db8:1:2::9"), network("2001:db8:1:3::9"));
for (let i = 0; i < VOTE_DEVICES; i++) assert.equal((await call("d.example.com", { ...one, ip: `2001:db8:5:6::${i + 1}`, token: tok(400 + i) })).status, 200);
assert.equal((await call("d.example.com", { ...one, ip: "2001:db8:5:6:ffff::1", token: tok(499) })).status, 429);

// a minute's writes per address
const flood = { ip: "203.0.113.6", method: "POST", trust: true, token: tok(300), at: now + 120000 };
for (let i = 0; i < VOTE_WRITES; i++) assert.equal((await call(`s${i}.example.com`, flood)).status, 200);
assert.equal((await call("over.example.com", flood)).status, 429);

// the Worker routes it
const viaWorker = await w.fetch(new Request("https://ifizbox.example/votes"), env);
assert.equal((await viaWorker.json()).enabled, true);
console.log("ok sourcevotes");
