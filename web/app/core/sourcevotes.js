// F619: source trust votes (concept K22, option B), the client side of the Worker's /votes (worker/src/sourcevotes.js).
// Pure JS: screens/sourcevotes.js draws what this returns.
// SPDX-License-Identifier: GPL-3.0-or-later
//
//   votePlace(source)          -> the place votes are kept under ("<host>" | "gh:<user>/<repo>", as trust is), or null
//                                 for a source on a private or local address: it is never sent or looked up
//   sharePct(trust, total)     -> whole percent, rounded down (so 74.9% reads 74 and is amber); null without votes
//   isLow(pct)                 -> under 75%: drawn in amber
//   shareText(pct)             -> "96% trust it"
//   resultText(trust, total)   -> the footer under Trust / Don't Trust
//   loadVotes(storage) / saveVote(storage, place, true | false | null)   this device's own votes
//   votesApi({ base, fetcher, token }) -> { all(), cast(place, trust | null) }
//     all()  -> { off: true } when the server keeps no votes (an older or self-hosted Worker), { sources: { place:
//               [trust, total] } } with every source that has enough of them, or null when it can't be reached
//     cast() -> { trust, total } (both null under MIN_VOTES); trust null takes the vote back. Throws ReviewError
import { placeOf } from "./safe-sources.js";
import { deviceToken, ReviewError } from "./reviews.js";
import { KEYS } from "./storagekeys.js";

export const MIN_VOTES = 10;
export const LOW_PCT = 75;

const HOST = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
const LOCAL = /\.(local|lan|internal|home|home\.arpa|localdomain|localhost|ts\.net|test|invalid|onion)$/;
// Private, loopback, link-local and CGNAT IPv4 (the Worker refuses these too: src/ssrf.js).
const PRIVATE_V4 = /^(0|10|127)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;

export function votePlace(source) {
  const place = placeOf(source);
  if (!place) return null;
  if (place.startsWith("gh:")) return place;
  const host = place.replace(/\.$/, "");
  return HOST.test(host) && !LOCAL.test(host) && !PRIVATE_V4.test(host) ? host : null;
}

export const sharePct = (trust, total) => (Number(total) > 0 ? Math.floor((100 * Number(trust)) / Number(total)) : null);
export const isLow = (pct) => pct != null && pct < LOW_PCT;
export const shareText = (pct) => `${pct}% trust it`;
export const resultText = (trust, total) => (total >= MIN_VOTES
  ? `${sharePct(trust, total)}% of ${Number(total).toLocaleString("en-US")} people trust this source.`
  : `Results show once ${MIN_VOTES} people have voted.`);

export function loadVotes(storage) {
  try {
    const v = JSON.parse(storage?.getItem(KEYS.sourceVotes) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export function saveVote(storage, place, trust) {
  const votes = loadVotes(storage);
  if (trust === null) delete votes[place];
  else votes[place] = Boolean(trust);
  try { storage?.setItem(KEYS.sourceVotes, JSON.stringify(votes)); } catch { /* private mode: forgotten */ }
}

export function votesApi({ base = "", fetcher = (...a) => globalThis.fetch(...a), token = () => deviceToken() } = {}) {
  return {
    async all() {
      let r;
      try { r = await fetcher(`${base}/votes`); } catch { return null; }
      if (!r.ok && r.status >= 500) return null;
      let body = null;
      try { body = await r.json(); } catch { /* not JSON: an older server */ }
      if (!body || body.enabled === false || typeof body.sources !== "object") return { off: true };
      return { sources: body.sources };
    },
    async cast(place, trust) {
      let r;
      try {
        r = await fetcher(`${base}/votes?source=${encodeURIComponent(place)}`, {
          method: trust === null ? "DELETE" : "POST", cache: "no-store",
          headers: { "X-Review-Token": await token(), ...(trust === null ? {} : { "Content-Type": "application/json" }) },
          ...(trust === null ? {} : { body: JSON.stringify({ trust }) }),
        });
      } catch {
        throw new ReviewError("network", "The review server can't be reached. Check the connection.");
      }
      let body = null;
      try { body = await r.json(); } catch { /* not JSON */ }
      if (!r.ok || !body) throw new ReviewError(body?.code ?? "server", body?.error ?? `The review server answered HTTP ${r.status}.`);
      return { trust: body.trust ?? null, total: body.total ?? null };
    },
  };
}
