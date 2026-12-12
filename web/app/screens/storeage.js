// F514: an AltStore app whose source copy is a whole major version behind the App Store's (BeReal 0.31 vs 3.x): in a
// list its version is red and "Older than the App Store's 3.2" stands under its name (the app page says it in a footer,
// altstore.js). The App Store's version comes with the batch lookup (core/applookup.js storeRatingsLoader), asked for the
// rows a list holds once they are drawn; the rows are drawn again when the answer is in.
// SPDX-License-Identifier: GPL-3.0-or-later
import { majorsBehind } from "../core/applookup.js";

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
