// F499: pull to refresh on an app's details page (the AltStore app page and the package page, both drawn by
// browse.js renderPackage): pulling down refetches that app's source (sources.js retrySource, as Changes' pull
// refreshes the sources) and draws the page again from the newest list: version, size and notes.
import { pullToRefresh } from "../nav/pullrefresh.js";
import { catalog, ALL } from "../catalog.js";
import { settings } from "../settings-store.js";
import { load as loadLazy } from "../lazy.js";

// Refetches the app's source, then redraws `body` with `draw(found)` for the page's newest row. The route's key may be
// "all sources" (a page opened from Search, Changes or Installed): the source is the one the package row is from.
// -> true when the page was redrawn. A refresh already running leaves the page; a source that did not answer redraws
// it from the old list.
export async function refreshPage(body, key, id, draw, { retry = (k) => loadLazy("sources").then((m) => m.retrySource(null, k)),
  fresh = (i, k) => catalog.partial.package(i, k), load = (k) => catalog.ensureSource(k) } = {}) {
  // B839: neither waits for other sources' downloads
  const now = await fresh(id, key);
  if (!now && key === ALL) return false;
  const source = now?.key ?? key;
  if (!(await retry(source))) return false;
  // B837: ask for the refetched list to be read before reading it
  await load(source).catch(() => {});
  const found = await fresh(id, key);
  if (!found || !body.isConnected) return false;
  const keep = [...body.children].filter((c) => c.className === "pull-clip"); // the pull area stays on its page
  body.replaceChildren(...keep);
  await draw(found);
  return true;
}

// Attaches the pull to a details page `body`; `draw(found)` draws the page into it again.
export function pagePull(body, key, id, draw, ctx = null) {
  let busy = false;
  try { // the pull is an extra: a DOM that can't hold its area (a test's fake) never costs the page
    return pullToRefresh(body, {
    busy: () => busy, settings,
    onRefresh: async () => {
      busy = true;
      try { if (await refreshPage(body, key, id, draw, { retry: (k) => loadLazy("sources").then((m) => m.retrySource(ctx, k)) })) settings.lastRefresh?.set(); }
      finally { busy = false; }
    },
    });
  } catch { return null; }
}

// F607: pull to refresh on one source's own page (the AltStore source page, the APT repo's sections page). The pull
// refetches that source alone (sources.js retrySource: its row on Sources spins, the error badge counts) and
// `redraw()` draws the page again from the new list. -> true when the page was redrawn. A refresh already running
// leaves the page; a source that did not answer redraws it from the old list.
export async function refreshSourcePage(body, key, redraw, { retry = (k) => loadLazy("sources").then((m) => m.retrySource(null, k)),
  load = (k) => catalog.ensureSource(k) } = {}) {
  if (key == null || !(await retry(key))) return false;
  // B838: the page reads lists only once the refetched one is in; B839: other sources' downloads aren't waited for
  await load(key).catch(() => {});
  if (!body.isConnected) return false;
  const keep = [...body.children].filter((c) => c.className === "pull-clip"); // the pull area stays on its page
  body.replaceChildren(...keep);
  await redraw();
  return true;
}

// Attaches the pull to a source's page `body`; `redraw()` draws the page into it again.
export function sourcePull(body, key, redraw, ctx = null) {
  let busy = false;
  try {
    return pullToRefresh(body, {
      busy: () => busy, settings,
      onRefresh: async () => {
        busy = true;
        try { if (await refreshSourcePage(body, key, redraw, { retry: (k) => loadLazy("sources").then((m) => m.retrySource(ctx, k)) })) settings.lastRefresh?.set(); }
        finally { busy = false; }
      },
    });
  } catch { return null; }
}
