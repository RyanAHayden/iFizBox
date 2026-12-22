// B709: shrinkIcon (source-icon.js) on the iPhone 7 (iOS 15.8). createImageBitmap of a downloaded JPEG drawn into a
// canvas killed the web content process when the canvas was read back, and that JPEG drew as a fully transparent
// canvas whatever it was drawn from. So: never createImageBitmap, and a canvas with no ink keeps the download.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shrinkIcon, ICON_SIDE } from "./source-icon.js";

// A page stand-in: Image (decode), canvases (drawImage, getImageData, toBlob) with a chosen ink, the blob: URLs.
function page({ width = 460, height = 460, ink = true } = {}) {
  const log = { bitmaps: 0, drawn: [], revoked: [], urls: [], blobs: 0 };
  const saved = {};
  const set = (k, v) => { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); };
  set("createImageBitmap", () => { log.bitmaps++; throw new Error("createImageBitmap must not be used"); });
  set("Image", class { constructor() { this.naturalWidth = width; this.naturalHeight = height; } decode() { return Promise.resolve(); } });
  set("document", { createElement: (tag) => {
    assert.equal(tag, "canvas");
    const canvas = {
      width: 0, height: 0,
      getContext: () => ({
        drawImage: (from, x, y, w, h) => log.drawn.push([from.naturalWidth ?? from.width, w, h]),
        getImageData: () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4).fill(ink ? 255 : 0) }),
      }),
      toBlob: (cb) => { log.blobs++; cb(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" })); },
    };
    return canvas;
  } });
  const realCreate = URL.createObjectURL, realRevoke = URL.revokeObjectURL;
  URL.createObjectURL = () => { const u = `blob:test/${log.urls.length}`; log.urls.push(u); return u; };
  URL.revokeObjectURL = (u) => log.revoked.push(u);
  const restore = () => {
    URL.createObjectURL = realCreate; URL.revokeObjectURL = realRevoke;
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  };
  return { log, restore };
}

test("a big icon is drawn from an <img>, halved down to the icon side, and comes back as a PNG", async () => {
  const { log, restore } = page();
  try {
    const out = await shrinkIcon(new Uint8Array([1, 2, 3]), "image/jpeg");
    assert.equal(log.bitmaps, 0);
    assert.deepEqual(Array.from(out), [0x89, 0x50, 0x4e, 0x47]);
    assert.equal(log.drawn.at(-1)[1], ICON_SIDE);
    assert.equal(log.drawn.length, 2); // 460 -> 230 -> 180
    assert.deepEqual(log.revoked, log.urls); // the blob: URL is let go, once it is done with
  } finally { restore(); }
});

test("an icon already small enough is kept as it is, and the blob: URL is let go", async () => {
  const { log, restore } = page({ width: 100, height: 100 });
  try {
    assert.equal(await shrinkIcon(new Uint8Array([1]), "image/png"), null);
    assert.equal(log.drawn.length, 0);
    assert.deepEqual(log.revoked, log.urls);
  } finally { restore(); }
});

test("a canvas that drew nothing keeps the download instead of storing a blank PNG", async () => {
  const { log, restore } = page({ ink: false });
  try {
    assert.equal(await shrinkIcon(new Uint8Array([1, 2, 3]), "image/jpeg"), null);
    assert.equal(log.blobs, 0);
    assert.deepEqual(log.revoked, log.urls);
  } finally { restore(); }
});
