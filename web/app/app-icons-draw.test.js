// app-icons.js toDataUrl: draws through an <img> (no createImageBitmap) and gives no data URL for a blank canvas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toDataUrl } from "./app-icons.js";

function stubs({ ink }) {
  const calls = { drawn: 0, revoked: 0 };
  globalThis.ifizboxNative = { call: async () => ({}) };
  const backend = { fetch: async () => ({ blob: async () => ({ size: 1 }) }) };
  globalThis.document = { createElement: () => ({
    getContext: () => ({
      drawImage: () => { calls.drawn++; },
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(0).map((_, i) => (ink && i % 4 === 3 ? 255 : 0)) }),
    }),
    toDataURL: () => "data:image/png;base64,AAAA",
  }) };
  globalThis.Image = class { set src(v) { Promise.resolve().then(() => this.onload?.()); } decode() { return Promise.resolve(); } };
  globalThis.URL.createObjectURL = () => "blob:x";
  globalThis.URL.revokeObjectURL = () => { calls.revoked++; };
  delete globalThis.createImageBitmap;
  return { calls, backend };
}

test("an icon is drawn through an <img>, with no createImageBitmap", async () => {
  const { calls, backend } = stubs({ ink: true });
  assert.equal(await toDataUrl("https://x.test/i.png", backend), "data:image/png;base64,AAAA");
  assert.equal(calls.drawn, 1);
  assert.equal(calls.revoked, 1);
});

test("a canvas with no ink gives no data URL, so the download is kept", async () => {
  const { backend } = stubs({ ink: false });
  assert.equal(await toDataUrl("https://x.test/i.png", backend), null);
});
