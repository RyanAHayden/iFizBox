// B58: a source row's icon <img> (Sources, Manage > Sources, Recommended). With a backend that fetches icon bytes
// itself (backend-native.js iconBytes: the app, where ATS keeps <img> off http repos such as BigBoss), the icon comes
// from the device's icon cache (core/iconcache.js): shown at once from memory or IndexedDB, refreshed at most daily in
// the background, kept when a refresh fails. The bytes reach the page only as a blob: URL in this <img>, never as
// markup. Without iconBytes (the website, whose proxy and browser cache keep icons), or when the cache has nothing
// and the repo never answered, the <img> walks the URLs itself as before (backend.assetUrl).
import { iconCache, openIconStore } from "./core/iconcache.js";

// F502: the largest side a stored icon keeps: about 3x the biggest it is drawn, the source page's 57pt (altstore.css
// .alt-icon).
export const ICON_SIDE = 180;

// Whether any pixel of the canvas is not fully transparent.
function hasInk(canvas) {
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
  return false;
}

// A downloaded icon bigger than ICON_SIDE as a PNG of that size (transparency kept), else null (kept as it is).
// Throws when the browser can't decode or draw it. Halved step by step: one big step drops fine lines.
export async function shrinkIcon(bytes, type) {
  // B709: decoded through an <img>, never createImageBitmap: on iOS 15.8 (iPhone 7) a canvas drawing an ImageBitmap
  // of a downloaded JPEG killed the web content process when the canvas was read back (toBlob/toDataURL), so the
  // page went blank on the first Sources visit and on every launch after it. The blob: URL stays until the PNG is
  // made: WebKit draws a decoded <img> from its URL again, and a revoked one drew nothing.
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let pic = img, picW = img.naturalWidth, picH = img.naturalHeight;
    const side = Math.max(picW, picH);
    if (side <= ICON_SIDE) return null;
    const w = Math.max(1, Math.round(picW * ICON_SIDE / side));
    const h = Math.max(1, Math.round(picH * ICON_SIDE / side));
    const draw = (from, width, height) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(from, 0, 0, width, height);
      return canvas;
    };
    while (picW >= 2 * w && picH >= 2 * h) {
      picW = Math.ceil(picW / 2);
      picH = Math.ceil(picH / 2);
      pic = draw(pic, picW, picH);
    }
    const last = draw(pic, w, h);
    // The same iPhone 7 draws that JPEG as nothing at all (a fully transparent canvas, whatever it is drawn from): a
    // blank PNG would replace the icon, so with no ink at all the download is kept as it is.
    if (!hasInk(last)) return null;
    const out = await new Promise((resolve) => last.toBlob(resolve, "image/png"));
    if (!out) throw new Error("the canvas gave no PNG");
    return new Uint8Array(await out.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

let shared = null;   // { cache, backend }
const shown = new Map(); // key -> { url, at, bytes, src }: this session's blob: URLs, for a redraw with no wait at all

function cacheFor(backend, opts = {}) {
  if (!backend?.iconBytes) return null;
  if (shared?.backend === backend && !opts.store) return shared.cache;
  let storeP = null;
  const lazy = opts.store ?? {
    get: async (k) => (await (storeP ??= openIconStore())).get(k),
    put: async (r) => (await (storeP ??= openIconStore())).put(r),
  };
  const cache = iconCache({ store: lazy, fetchIcon: (u) => backend.iconBytes(u), shrink: shrinkIcon, ...(opts.now ? { now: opts.now } : {}) });
  if (!opts.store) shared = { cache, backend };
  return cache;
}

const sameBytes = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);

function blobSrc(key, rec) {
  const had = shown.get(key);
  if (had && had.url === rec.url) {
    // B564: the same stored record as last time (url and when it was written): no walk over up to 4 MB per redraw.
    if (had.at === rec.at) return had.src;
    if (sameBytes(had.bytes, rec.bytes)) { had.at = rec.at; return had.src; }
  }
  // A changed icon gets a new blob: URL; the old one stays valid for rows still showing it (icons rarely change).
  const src = URL.createObjectURL(new Blob([rec.bytes], { type: rec.type }));
  shown.set(key, { url: rec.url, at: rec.at, bytes: rec.bytes, src });
  return src;
}

// The plain way: each URL in turn through assetUrl, removed when none loads.
function walk(img, urls, backend) {
  const list = urls.map((u) => (backend?.assetUrl ? backend.assetUrl(u) : u));
  img.onerror = () => (list.length ? (img.src = list.shift()) : img.remove());
  if (list.length) img.src = list.shift();
  else img.remove();
}

// An <img> for the source `key` whose icon may be at `urls` (core/sources.js sourceIcons), in order. It gets the
// class "loaded" once it shows something (sources.css hides it until then, so the letter shows through).
// opts.store / opts.now: a stand-in store and clock (tests).
export function sourceIconImage(key, urls, backend, opts = {}) {
  const img = new Image();
  img.alt = "";
  img.decoding = "async";
  img.onload = () => img.classList.add("loaded");
  const list = (urls ?? []).filter(Boolean);
  const cache = key ? cacheFor(backend, opts) : null;
  if (!cache) {
    walk(img, list, backend);
    return img;
  }
  const mem = shown.get(key);
  if (mem) img.src = mem.src;
  // F583: the shell's disk copy (ifizbox://app/icon/<key>) draws at once, even with no network; the cache below
  // then refreshes it (and fetching stores it in the shell). A 404 means not kept yet: nothing is drawn from here.
  if (!mem && typeof backend.keptIconUrl === "function" && list.length) {
    const kept = list.map((u) => backend.keptIconUrl(u));
    img.keptProbe = (async () => {
      for (const k of kept) {
        try { const r = await fetch(k); if (r.ok) { if (!img.getAttribute("src")) img.src = k; return true; } } catch { /* next */ }
      }
      return false;
    })();
  }
  const show = (rec) => { const src = blobSrc(key, rec); if (img.src !== src) img.src = src; };
  img.done = cache.load(key, list, show).then(async (rec) => {
    // F583: an icon the page's store has but the shell doesn't keep yet (seen before the shell kept any): hand it over
    if (rec?.bytes && img.keptProbe && typeof backend.keepIcon === "function" && !(await img.keptProbe)) {
      backend.keepIcon(rec.url, rec.bytes).catch(() => {});
    }
    // Nothing known and nothing learned (the shell couldn't ask, or no answer yet): the old way, https only, as the
    // web view can't load http. A source known to have no icon stays a letter.
    if (!rec && !img.getAttribute("src")) walk(img, list.filter((u) => /^https:/i.test(u)), backend);
    return rec;
  }, () => null);
  return img;
}

// Tests: forget this session's blob: URLs and the shared cache.
export function resetSourceIcons() {
  for (const { src } of shown.values()) { try { URL.revokeObjectURL(src); } catch { /* not a blob: URL */ } }
  shown.clear();
  shared = null;
}
