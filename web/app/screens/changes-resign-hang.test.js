// B694: in the sideload app, Changes with a Needs Re-sign row drew nothing (loading rows only) until the slowest source
// had answered or been given up on: the re-sign rows' icons were looked up through the catalog's waiting reads. A
// source that never answers now holds back no row.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.localStorage.setItem("ifizbox.swipeHint", "1"); // the row swipe hint measures layout the fake DOM hasn't
globalThis.fetch = async () => { throw new Error("offline"); };
globalThis.document = fakeDocument();
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const n = create(tag);
  n.clientHeight = 800;
  n.scrollTop = 0;
  n.offsetTop = 0;
  Object.defineProperty(n, "innerHTML", { configurable: true, set(html) {
    if (!String(html).includes("pull-refresh")) return;
    const area = create("div");
    area.className = "pull-refresh";
    for (const c of ["pull-title", "pull-time"]) { const s = create("span"); s.className = c; area.append(s); }
    n.append(area);
  } });
  return n;
};

// The sideload app: one signed app whose signature ends in two days (a Needs Re-sign row).
const expires = new Date(Date.now() + 2 * 864e5).toISOString();
globalThis.ifizboxNative = { mode: "sideload", jailbreak: null, call: async (m) => {
  if (m === "signing.installed") return { apps: [{ bundleId: "test.signed.app", name: "Signed App", version: "1.0", expires }] };
  return null;
} };

const { getBackend } = await import("../backend.js");

const uri = (n) => `https://example.test/${n}.json`;
const body = (n) => JSON.stringify({ name: n, identifier: `test.${n}`, apps: [{ name: `App ${n}`, bundleIdentifier: `test.app.${n}`,
  versions: [{ version: "1.0", date: new Date().toISOString(), downloadURL: `https://example.test/${n}.ipa`, size: 1 }] }] });
const records = ["one", "stuck"].map((n) => ({ key: `alt:${uri(n)}`, kind: "altstore", uri: uri(n), name: n, updated: Date.now(), error: null }));

const backend = getBackend();
backend.sources = async () => records.map((r) => ({ ...r }));
backend.text = (u) => (u === uri("one") ? Promise.resolve(body("one")) : new Promise(() => {})); // "stuck" never answers

const settle = (ms = 600) => new Promise((r) => setTimeout(r, ms));

test("a Needs Re-sign row and the landed sources list while another source never answers", async () => {
  const changes = await import("./changes.js");
  const { catalog } = await import("../catalog.js");
  const page = fakePage();
  changes.init({ setBadge() {} });
  changes.render(page, { tab: "changes", path: [] }, { setBadge() {} }, { rightButton: () => null });
  await settle();
  assert.equal(catalog.loading(), true, "stuck is still out");
  assert.match(page.textContent, /Signed App/, "the re-sign row is drawn");
  assert.match(page.textContent, /App one/, "the source that answered is listed");
  catalog.setLoadTimeout(50); // let the test end
  records[1].updated = Date.now() + 1000;
  await catalog.ensure();
});
