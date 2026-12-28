// F514: an AltStore app whose source copy is a whole major version behind the App Store's (BeReal 0.31 vs 3.x): in a
// list its version is red and "Older than the App Store's 3.2" stands under its name (the app page says it in a footer,
// altstore.js). The App Store's version comes with the batch lookup (core/applookup.js storeRatingsLoader), asked for the
// rows a list holds once they are drawn; the rows are drawn again when the answer is in.
// SPDX-License-Identifier: GPL-3.0-or-later
import { majorsBehind, isBundleId, BATCH } from "../core/applookup.js";
import { storeLookup } from "../catalog.js";
import { settings } from "../settings-store.js";

// The App Store's version when `row`'s copy is a whole major version behind it, else null. `info`: the batch lookup's
// [average, count, App Store name, App Store version] for the row's bundle ID. A modded app keeps the original's bundle
// ID, and the version check goes by bundle ID alone, like the app page's footer; only the ratings need the name (F457).
export function olderThanStore(row, info) {
  if (!row?.bundle || !Array.isArray(info) || !info[3]) return null;
  return majorsBehind(row.version, info[3]) ? String(info[3]) : null;
}

export const olderLine = (storeVersion) => `Older than the App Store's ${storeVersion}`;

// Wires a list to the App Store: -> { take(rows), versionOf(row) }. `load(bundleIds)` answers the batch lookup's entries by
// lower-case bundle ID; `done` runs when answers came in (draw the rows again). Kept by bundle ID, judged per row: two
// sources list one app in two versions.
export function olderWatcher(load, done, retry = (f) => setTimeout(f, 5000)) {
  const known = new Map(); // lower-case bundle ID -> the App Store's entry
  const asked = new Set();
  const retried = new Set(); // asked again once after a slow answer
  return {
    versionOf: (row) => (row?.bundle ? olderThanStore(row, known.get(row.bundle.toLowerCase())) : null),
    async take(rows) {
      const ids = [...new Set(rows.filter((r) => r?.bundle).map((r) => r.bundle.toLowerCase()))].filter((i) => !asked.has(i));
      if (!ids.length) return;
      for (const i of ids) asked.add(i);
      let got = null;
      try { got = await load(ids); } catch { /* asked again with the next rows */ }
      if (!got) { for (const i of ids) asked.delete(i); return; }
      let any = false;
      for (const i of ids) if (got[i]) { known.set(i, got[i]); any = true; }
      if (any) done();
      // A slow answer comes back as nothing: the loader keeps it when it lands, so ask once more a little later.
      const late = rows.filter((r) => r?.bundle && ids.includes(r.bundle.toLowerCase()) && !got[r.bundle.toLowerCase()] && !retried.has(r.bundle.toLowerCase()));
      if (late.length && retry) {
        for (const r of late) { retried.add(r.bundle.toLowerCase()); asked.delete(r.bundle.toLowerCase()); }
        retry(() => this.take(late));
      }
    },
  };
}

// F618: Hide Outdated Apps (the Filter panel's switch, one of the shared list filters): an app olderThanStore is left out
// of a list. A filter needs the App Store's version of every app in the list, not only of the rows on screen, so the
// ones with no kept answer are asked for in the background, BATCH a request and at most `perMinute` requests (Apple
// allows an address about 20, and app pages ask too), the latest list's first. Apps with no answer (yet) stay.
//   -> { active(), ready(), rows(rows, limit), subscribe(f) -> unsubscribe }; f() runs as answers come in.
// `lookup()` -> core/applookup.js storeRatingsLoader's load (with known), `active()` -> the switch is on.
export function outdatedFilter({ lookup, active, perMinute = 15, wait = 30000, retryAfter = 30000, tries = 3,
  now = () => Date.now(), sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  let load = null, queue = [], running = false, sent = [];
  const failed = new Map(); // id -> [requests with no answer, when the last was]
  const listeners = new Set();
  const idOf = (row) => (row?.bundle && isBundleId(row.bundle) ? row.bundle.toLowerCase() : null);
  const known = (id) => load?.known(id);
  const due = (id) => !load || load.due(id);
  const givenUp = (id) => (failed.get(id)?.[0] ?? 0) >= tries && now() - failed.get(id)[1] < 10 * 60000;
  const tell = () => { for (const f of [...listeners]) { try { f(); } catch { /* one list's error stops no other */ } } };
  const ready = async () => { try { load ??= await lookup(); } catch { /* asked again next time */ } };

  async function run() {
    if (running) return;
    running = true;
    try {
      const late = !load;
      await ready();
      if (!load) return;
      if (late) tell(); // the answers kept from before
      while (active()) {
        queue = queue.filter(due);
        if (!queue.length) break;
        sent = sent.filter((at) => now() - at < 60000);
        if (sent.length >= perMinute) { await sleep(sent[0] + 60000 - now()); continue; }
        const part = queue.splice(0, BATCH);
        sent.push(now());
        await load(part, wait);
        const missed = part.filter(due);
        if (missed.length < part.length) tell();
        if (!missed.length) continue;
        for (const id of missed) failed.set(id, [givenUp(id) ? tries : ((failed.get(id)?.[0] ?? 0) % tries) + 1, now()]);
        queue.push(...missed.filter((id) => !givenUp(id)));
        await sleep(retryAfter); // offline, or Apple is refusing: don't keep asking
      }
    } finally { running = false; }
  }

  return {
    active,
    ready,
    // `rows` without the outdated ones, the first `limit` of them; asks for those of them with no answer yet.
    rows(rows, limit = Infinity) {
      if (!active()) return limit < rows.length ? rows.slice(0, limit) : rows;
      const hidden = [];
      let out = rows.filter((r) => {
        const id = idOf(r), old = id && olderThanStore(r, known(id));
        if (old) hidden.push(r);
        return !old;
      });
      if (limit < out.length) out = out.slice(0, limit);
      // the hidden ones too: an old answer is asked for again, or they would stay hidden on it
      const ask = [...new Set([...out, ...hidden].map(idOf).filter((id) => id && due(id) && !givenUp(id)))];
      if (ask.length) {
        const first = new Set(ask);
        queue = [...ask, ...queue.filter((id) => !first.has(id))];
        run().catch(() => {});
      }
      return out;
    },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}

// The app's one: every list with a Filter button goes by it.
export const outdated = outdatedFilter({ lookup: storeLookup, active: () => settings.listFilters.get().hideOutdated === true });
