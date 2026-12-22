// SPDX-License-Identifier: GPL-3.0-or-later
// F566: icons that don't pop in. An icon tile keeps its size and shows its fallback (the section icon) from the start;
// its picture is hidden (opacity 0, the page's CSS) until img.decode() resolves, then fades in (opacity only, 150 ms,
// style.css .icon-fade). A picture already shown this session, or one the HTTP cache hands over at once, shows with
// no fade, and a recycled row that comes back to a picture it showed doesn't fade again.
//
//   showIcon(img, src, opts)   sets img.src and reveals it as above
//   revealIcon(img, opts)      the same for an <img> whose src is already set
//   iconSeen(src)              whether this URL was shown this session (the no-fade path)
//     opts.accept(img)         false: not an icon (a banner), the img is removed
//     opts.onShow(img)         the picture is on show      opts.onFail(img)   it failed (default: img removed)

const seen = new Set();
// B635: one spelling per picture. A row records img.currentSrc (the browser's: host lowercased, spaces and non-ASCII
// percent-encoded) while the page asks with the raw URL; both are put through URL first so they meet.
const norm = (src) => { try { return new URL(src, globalThis.location?.href).href; } catch { return src; } };
export const iconSeen = (src) => seen.has(norm(src));
export const forgetIcons = () => seen.clear();
// B637: a picture a plain list row loaded (nav/ui.js) counts as seen too, so the page opened from the row starts with it.
export const markIconSeen = (src) => { if (src) seen.add(norm(src)); };

export const FADE_CLASS = "icon-fade";

function show(img, src, o, instant) {
  if (o.accept && o.accept(img) === false) { img.remove?.(); return; }
  seen.add(norm(src));
  if (instant) img.classList.remove(FADE_CLASS); else img.classList.add(FADE_CLASS);
  img.classList.add("loaded");
  o.onShow?.(img);
}

function fail(img, o) {
  if (o.onFail) o.onFail(img); else img.remove?.();
}

export function revealIcon(img, o = {}) {
  const src = img.currentSrc || img.getAttribute?.("src") || img.src;
  if (!src) return;
  const live = () => (img.currentSrc || img.getAttribute?.("src") || img.src) === src; // the row was recycled meanwhile
  if (iconSeen(src) || (img.complete && img.naturalWidth > 0)) { show(img, src, o, true); return; }
  const done = () => { if (live()) show(img, src, o, false); };
  const broken = () => { if (live()) fail(img, o); };
  if (typeof img.decode === "function") {
    img.decode().then(done, () => (img.complete && img.naturalWidth > 0 ? done() : broken()));
  } else {
    img.onload = done;
    img.onerror = broken;
  }
}

export function showIcon(img, src, o = {}) {
  if (img.getAttribute?.("src") !== src) img.src = src;
  revealIcon(img, o);
}

// B628: how a page's big icon starts. A picture a row already showed (same URL) is put on at once: decoded
// synchronously, no fade, so no frame shows the placeholder; any other one fades in once decoded.
export function startMode(src) { return iconSeen(src) ? "instant" : "fade"; }

// B637: the same for a big icon <img> already made with its src (the AltStore app page's): a seen picture decodes
// synchronously and loads eagerly; revealIcon then shows it with no fade.
export function bigIconInstant(img) {
  const src = img.currentSrc || img.getAttribute?.("src") || img.src;
  if (src && iconSeen(src)) { img.decoding = "sync"; img.loading = "eager"; }
}

// B691: the page a row opens shows a loading skeleton for a few frames; its big icon box would be a grey square. The
// picture of the row just tapped (seen, so already loaded) goes in that box instead, so the first frame has the icon.
let tapped = null;
const TAP_MS = 2000;
export function rememberTappedIcon(src, now = Date.now()) { tapped = src ? { src, at: now } : null; }
export function tappedIcon(now = Date.now()) { return tapped && now - tapped.at < TAP_MS && iconSeen(tapped.src) ? tapped.src : null; }

export function showBigIcon(img, src, o = {}) {
  if (startMode(src) === "instant") img.decoding = "sync";
  showIcon(img, src, o);
}
