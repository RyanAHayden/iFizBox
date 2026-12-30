// F499: pull to refresh on an app's details page (the AltStore app page and the package page, both drawn by
// browse.js renderPackage): pulling down refetches that app's source (sources.js retrySource, as Changes' pull
// refreshes the sources) and draws the page again from the newest list: version, size and notes.
import { pullToRefresh } from "../nav/pullrefresh.js";
import { catalog } from "../catalog.js";
import { settings } from "../settings-store.js";
import { load as loadLazy } from "../lazy.js";

// Refetches the app's source, then redraws `body` with `draw(found)` for the page's newest row. The route's key may be
// "all sources" (a page opened from Search, Changes or Installed): the source is the one the package row is from.
// -> true when the page was redrawn. A refresh already running leaves the page; a source that did not answer redraws
// it from the old list.
export async function refreshPage(body, key, id, draw, { retry = (k) => loadLazy("sources").then((m) => m.retrySource(null, k)),
  fresh = (i, k) => catalog.package(i, k), load = () => catalog.ensure() } = {}) {
  const now = await fresh(id, key);
  if (!now || !(await retry(now.key ?? key))) return false;
  // B837: package() waits only for a load already under way: ask for the refetched list to be read before reading it
  await load().catch(() => {});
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
  load = () => catalog.ensure() } = {}) {
  if (key == null || !(await retry(key))) return false;
  // B838: the refetch's catalog load can be queued behind one still out: the page reads lists only once it is in
  await load().catch(() => {});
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
