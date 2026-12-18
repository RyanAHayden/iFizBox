// B670: Mark as Not Installed on an app with a pending update: the Changes tab badge drops with the record, even
// while another source is still loading (a source that hangs keeps the catalog loading; a count from part of the
// sources used to only ever raise the badge, so the 1 stayed).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.fetch = async () => { throw new Error("offline"); };
globalThis.document = fakeDocument();
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.ifizboxNative = { mode: "sideload", call: async () => ({}) };
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const n = create(tag);
  n.clientHeight = 800;
  n.scrollTop = 0;
  n.offsetTop = 0;
  n.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 400, width: 400, height: 800 });
  Object.defineProperty(n, "innerHTML", { configurable: true, set(html) {
    if (!String(html).includes("pull-refresh")) return;
    const area = create("div");
    area.className = "pull-refresh";
    for (const c of ["pull-title", "pull-time"]) { const s = create("span"); s.className = c; area.append(s); }
    n.append(area);
  } });
  return n;
};

const { getBackend } = await import("../backend.js");
const uri = (n) => `https://example.test/${n}.json`;
const key = (n) => `alt:${uri(n)}`;
const body = JSON.stringify({ name: "fb", identifier: "test.fb", apps: [{ name: "Facebook", bundleIdentifier: "com.fb",
  versions: [{ version: "2.0", date: new Date().toISOString(), downloadURL: "https://example.test/fb.ipa", size: 1 }] }] });
const records = ["fb", "stuck"].map((n) => ({ key: key(n), kind: "altstore", uri: uri(n), name: n, updated: Date.now(), error: null }));
const backend = getBackend();
backend.sources = async () => records.map((r) => ({ ...r }));
backend.text = (u) => (u === uri("fb") ? Promise.resolve(body) : new Promise(() => {})); // "stuck" never answers

test("forgetting an app with a pending update drops the Changes badge while a source is still loading", async () => {
  const { apps, recordInstall, removeInstall } = await import("../core/installed.js");
  const changes = await import("./changes.js");
  const { catalog } = await import("../catalog.js");
  const store = await apps();
  await recordInstall(store, { id: "com.fb", name: "Facebook", version: "1.0", source: uri("fb"), key: key("fb"), date: Date.now() });
  const badges = [];
  const ctx = { setBadge: (tab, n) => { if (tab === "changes") badges.push(n); } };
  changes.init(ctx);
  changes.render(fakePage(), { tab: "changes", path: [] }, ctx, { rightButton: () => null });
  await new Promise((f) => setTimeout(f, 800));
  assert.ok(catalog.loading(), "the stuck source keeps the catalog loading");
  assert.equal(badges.at(-1), 1, "the pending update is counted: " + badges.join(","));
  await removeInstall(store, "com.fb");
  await new Promise((f) => setTimeout(f, 800));
  assert.equal(badges.at(-1), 0, "badge after forget: " + badges.join(","));
});
