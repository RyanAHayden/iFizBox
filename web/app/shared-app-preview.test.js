// B680a: the preview page made of a shared link's own words.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkPreviewApp, previewOf, settlePreview } from "./shared-app-preview.js";

const SRC = "https://www.fastsign.dev/apps.json";

test("the link's name and icon make the page; the source's host is the author; no download", async () => {
  const p = await linkPreviewApp({ id: "com.x.y", source: SRC, name: "Fast", icon: "https://i.example/i.png" });
  assert.equal(p.stanza.name, "Fast");
  assert.equal(p.stanza.iconUrl, "https://i.example/i.png");
  assert.equal(p.stanza.author, "fastsign.dev");
  assert.equal(p.stanza.downloadURL, undefined);
  assert.equal(previewOf("com.x.y", p.key), p);
});

test("no name: the App Store's, else the bundle ID; no icon: none", async () => {
  const a = await linkPreviewApp({ id: "com.a.b", source: SRC }, { lookup: async () => ({ trackName: "Store Name" }) });
  assert.equal(a.stanza.name, "Store Name");
  assert.ok(!a.stanza.iconUrl);
  const b = await linkPreviewApp({ id: "com.c.d", source: SRC }, { lookup: async () => { throw new Error("offline"); } });
  assert.equal(b.stanza.name, "com.c.d");
});

test("Install on it offers the source and stays on the page", async () => {
  const p = await linkPreviewApp({ id: "com.x.z", source: SRC, name: "Z" });
  const urls = [];
  assert.equal(await settlePreview(p, async (u) => { urls.push(u); return { key: "k" }; }), false);
  assert.deepEqual(urls, [SRC]);
  assert.equal(await settlePreview(p, async () => null), false);
});
