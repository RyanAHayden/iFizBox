// F469: a shared /app?id=<id>&source=<url> link (core/handoff.js parseAppLink): the app's page from that source. A
// source not in the list is read, not added (F495, below); one listed but never read yet is loaded before the page opens. app.js hands in everything, so this runs without a DOM.
// SPDX-License-Identifier: GPL-3.0-or-later
import { shareSourceOf } from "./core/handoff.js";
import { sourceMatchKey } from "./core/sources.js";
import { neverLoaded } from "./core/altstore.js";

// A route object, as ctx.go takes (router.js), not its hash.
export const appPageRoute = (id, key) => ({ tab: "search", path: [`package:${id}${key ? `@${key}` : ""}`] });

// The listed record of the source at `url`, in any spelling of it, or null.
export function listedSource(list, url) {
  const want = sourceMatchKey(url);
  return (want && (list ?? []).find((s) => sourceMatchKey(shareSourceOf(s)) === want)) || null;
}

// The Sources tab's own load (reload bar, badge), then whatever run was already under way.
async function load(screen, ctx) {
  await screen.loadNew(ctx, { retry: new Set() });
  if (screen.isLoading()) await new Promise((resolve) => { const off = screen.onSettled(() => { off(); resolve(); }); });
}

// add(url) -> the saved record or null (screens/manage.js addSource); sourcesScreen() -> screens/sources.js, inited;
// has(id) -> the app is in some listed source; go(route); read(link) -> the app's package read from a source not in
// the list (shared-app-preview.js; null when it can't be). -> the route opened, or null.
// F495: a source not in the list is not offered first: the app's page opens from it, read but not added, and Install
// adds it (shared-app-preview.js settlePreview). Only when the app can't be read from it is the source offered.
// B680a: `fallback(link)` (the website only) -> a preview made of the link's own words when the source can't be read;
// with it the page opens and add is never called. Without it (the app) the source is offered as before.
export async function openSharedApp(link, { backend, ctx, add, sourcesScreen, has, go, read = async () => null, fallback = null }) {
  const { id, source } = link;
  const open = (key) => { const to = appPageRoute(id, key); go(to); return to; };
  const screen = await sourcesScreen(); // first: an add starts its load from this screen, with its ctx
  let found = listedSource(await backend.sources(), source);
  if (!found) {
    const preview = (await read(link)) ?? (fallback ? await fallback(link) : null);
    if (preview) return open(preview.key);
  }
  if (!found) {
    found = await add(source);
    // Cancel, or an add that failed or was already there under another URL: the page only if some source lists it.
    if (!found) return (await has(id)) ? open(null) : null;
  }
  if (neverLoaded(found) || found.error) await load(screen, ctx);
  // The page reads the catalog; a load begun before the source was there is shared by the first call, not the second.
  await ctx.loadData();
  await ctx.loadData();
  return open(found.key);
}
