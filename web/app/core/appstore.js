// B644: the App Store's category (primaryGenreName) of every app that has a bundle ID, for Browse's sections
// (core/altparse.js appSection). Asked in batches of BATCH bundle IDs (core/applookup.js batchLookupUrl), a few batches at
// a time (or when `turn` lets each go: the app's paced queue, B762), and kept on disk (`store`, localStorage-like) across launches: a genre for a month, "the App Store doesn't know
// this app" for a week. Pure JS, no DOM; catalog.js owns the one instance and tells Browse as answers come in.
//
//   genreCache({ get, country, direct, store, now, parallel, turn }) -> {      turn(send) runs send() when a request may go
//     genreOf(id)    the genre kept for a bundle ID (any case), "" when the App Store doesn't know it, null: not asked
//     genres()       { bundle ID lower case: genre } for every kept genre
//     fill(ids)      asks for the ids with no fresh answer, in the background: -> Promise settled when all answered;
//                    calls onChange after each batch that answered
//     onChange(f)    -> unsubscribe
//     pending()      how many ids are being asked }
import { BATCH, batchLookupUrl, parseBatch } from "./applookup.js";
import { KEY_PREFIXES } from "./storagekeys.js";

export const GENRE_TTL = 30 * 24 * 3600 * 1000;
export const UNKNOWN_TTL = 7 * 24 * 3600 * 1000;
const BUNDLE = /^[A-Za-z0-9.-]{1,155}$/;
const SAVE_EVERY_MS = 1500;

export function genreCache({ get, country = "us", direct = false, store = null, now = () => Date.now(), parallel = 3, turn = (send) => send() }) {
  const key = `${KEY_PREFIXES.storeGenres}1.${country}`;
  const kept = new Map(); // id -> [asked at, genre ("" = unknown to the App Store)]
  const busy = new Set();
  const listeners = new Set();
  const fresh = (id) => {
    const v = kept.get(id);
    return Boolean(v) && now() - v[0] < (v[1] ? GENRE_TTL : UNKNOWN_TTL);
  };
  try {
    for (const [id, v] of Object.entries(JSON.parse(store?.getItem(key) ?? "{}"))) {
      if (Array.isArray(v) && typeof v[1] === "string") kept.set(id, v);
    }
  } catch { /* unreadable: ask again */ }
  let savedAt = 0;
  const save = (force = false) => {
    if (!force && now() - savedAt < SAVE_EVERY_MS) return;
    savedAt = now();
    try { store?.setItem(key, JSON.stringify(Object.fromEntries([...kept.keys()].filter(fresh).map((id) => [id, kept.get(id)])))); } catch { /* full or private: memory only */ }
  };
  const tell = () => { for (const f of [...listeners]) { try { f(); } catch { /* one listener's error stops no other */ } } };

  async function ask(part) {
    try {
      const got = parseBatch(await get(batchLookupUrl(part, country, { direct })));
      if (!got) return false;
      const at = now();
      for (const id of part) kept.set(id, [at, got[id]?.[4] ?? ""]);
      save();
      tell();
      return true;
    } catch { return false; /* asked again next time */ } finally { for (const id of part) busy.delete(id); }
  }

  const genreOf = (id) => {
    const k = String(id ?? "").toLowerCase();
    return fresh(k) ? kept.get(k)[1] : null;
  };
  return {
    genreOf,
    genres() {
      const out = {};
      for (const id of kept.keys()) if (fresh(id) && kept.get(id)[1]) out[id] = kept.get(id)[1];
      return out;
    },
    async fill(ids) {
      const want = [...new Set((ids ?? []).map((i) => String(i ?? "").toLowerCase()))].filter((i) => BUNDLE.test(i) && !fresh(i) && !busy.has(i)).sort();
      for (const id of want) busy.add(id);
      const parts = [];
      for (let n = 0; n < want.length; n += BATCH) parts.push(want.slice(n, n + BATCH));
      // busy is cleared here too: a turn that is never given sends nothing
      const lane = async () => { for (let p = parts.shift(); p; p = parts.shift()) { await turn(() => ask(p)); for (const id of p) busy.delete(id); } };
      await Promise.all(Array.from({ length: Math.min(parallel, parts.length) }, lane));
      if (want.length) save(true);
    },
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    pending: () => busy.size,
  };
}
