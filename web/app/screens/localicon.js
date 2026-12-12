// SPDX-License-Identifier: GPL-3.0-or-later
// F567: a package's Icon that is a file on the device (file:///Applications/X.app/icon.png, an installed app's own),
// read by the jailbreak shell (backend.localIconBytes) and shown as a blob: URL. Where the backend can't (the site, the
// sideload build) or the file isn't readable, the answer is null and the row keeps the section's icon.
//
//   localIconSrc(url, backend?) -> Promise<blob: URL | null>   one read per URL, kept for the session
//   localIconFor(box, look)     paints box's <img> from look.local (packageIcon's) when look has no web src
import { getBackend } from "../backend.js";
import { showIcon } from "../icon-fade.js";

const done = new Map(); // url -> Promise<string | null>

export function localIconSrc(url, backend = null) {
  let b = backend;
  if (!b) { try { b = getBackend(); } catch { return Promise.resolve(null); } }
  if (!url || typeof b?.localIconBytes !== "function") return Promise.resolve(null);
  let p = done.get(url);
  if (!p) {
    // F583: the shell's disk copy first (no read of the device file, works with the app's own copy kept)
    const kept = typeof b.keptIconUrl === "function" ? fetch(b.keptIconUrl(url)).then((r) => (r.ok ? r.blob() : null), () => null) : Promise.resolve(null);
    p = kept.then((blob) => blob ? URL.createObjectURL(blob) : b.localIconBytes(url).then(({ type, bytes }) => URL.createObjectURL(new Blob([bytes], { type }))).catch(() => null));
    done.set(url, p);
  }
  return p;
}

export function localIconFor(box, look, backend = null) {
  if (look.src || !look.local) return;
  localIconSrc(look.local, backend).then((src) => {
    if (!src || !box.isConnected) return;
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    showIcon(img, src);
    box.append(img);
  });
}
