import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.URL.createObjectURL ??= () => "blob:test";
const { localIconSrc } = await import("./localicon.js");

test("F567: a file:/// icon is read once through the backend and shown as a blob", async () => {
  let reads = 0;
  const backend = { localIconBytes: async () => { reads++; return { type: "image/png", bytes: new Uint8Array([1, 2]) }; } };
  const a = await localIconSrc("file:///Applications/A.app/icon.png", backend);
  const b = await localIconSrc("file:///Applications/A.app/icon.png", backend);
  assert.match(a, /^blob:/);
  assert.equal(a, b);
  assert.equal(reads, 1);
});

test("F567: no reader (the site, the sideload build) or a failed read: null, the section icon stays", async () => {
  assert.equal(await localIconSrc("file:///Applications/B.app/icon.png", {}), null);
  const bad = { localIconBytes: async () => { throw new Error("not_found: no such file"); } };
  assert.equal(await localIconSrc("file:///Applications/C.app/icon.png", bad), null);
  assert.equal(await localIconSrc("", bad), null);
});
