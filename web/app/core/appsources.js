// Find App Sources (B272, screens/moresources.js #/sources/more/apps): the AltStore sources to browse and add. It
// listed only Recommended's app sources not added yet, so once those were in (Recommended's Add All) the page was
// empty. Now it is a directory: Recommended's app sources, then more checked ones (below), added ones kept with
// ADDED, so the page is never empty while the list has entries.
//
//   APP_SOURCE_DIRECTORY        the checked sources Find App Sources shows beyond Recommended (Recommended's entry shape;
//                               ../lists.json `directory`, F645)
//   findAppSources(recs, opts)  -> Recommended's AltStore entries, then the directory's, a URL once, piracy-listed ones
//                                  (`blocked(url)`, core/warnings.js sourceWarning) left out
//
// The bar for a directory entry, as Recommended's: run by the app's own developer or the mod's own maintainer (named
// in its README or site), free, and never a source of cracked or decrypted paid apps, re-hosted mods of someone
// else's work, or "premium unlocked" builds; nothing on Canister's piracy list. Each was read live with
// tools/recommended_check.py on the file's `directoryChecked` date (what it carries is its `why`);
// journal/2026-11-21-b272-find-more-sources/ lists the ones left out and why.

import { DIRECTORY as APP_SOURCE_DIRECTORY } from "./livelists.js";

export { APP_SOURCE_DIRECTORY };
export { DIRECTORY_CHECKED } from "./livelists.js";

const urlKey = (u) => String(u ?? "").trim().toLowerCase().replace(/\/+$/, "");

export function findAppSources(recs, { blocked = () => false, directory = APP_SOURCE_DIRECTORY } = {}) {
  const seen = new Set();
  const out = [];
  for (const r of [...(recs ?? []).filter((x) => x?.kind === "source" && !x.jailbreak), ...(directory ?? [])]) {
    const k = urlKey(r.url);
    if (!k || seen.has(k) || blocked(r.url)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}
