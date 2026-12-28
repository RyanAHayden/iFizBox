// B760: a list asks the App Store at Apple's pace (about 20 requests a minute an address), however many rows it has and
// however many of them have no picture of their own. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.document = fakeDocument();
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const n = create(tag);
  n.clientHeight = 800;
  n.scrollTop = 0;
  n.offsetTop = 0;
  return n;
};
globalThis.innerWidth = 320;
const lookups = []; // the bundle IDs of every App Store request
let inFlight = 0, mostAtOnce = 0;
globalThis.fetch = async (url) => {
  const asked = new URL(url, "https://site.test").searchParams.get("bundleIds");
  if (!asked) return { ok: false, status: 404, text: async () => "" };
  const ids = asked.split(",");
  lookups.push(ids);
  mostAtOnce = Math.max(mostAtOnce, ++inFlight);
  await new Promise((r) => setTimeout(r, 5));
  inFlight--;
  return { ok: true, text: async () => JSON.stringify({ results: ids.map((bundleId) => ({ bundleId, version: "3.2", primaryGenreName: "Games" })) }) };
};

const browse = await import("./browse.js");

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const row = (i) => ({ id: `com.big${i}`, bundle: `com.big${i}`, name: `App ${i}`, key: "alt:x", version: "1.0", short: "", kind: "ipa" });

// One source, 3,992 apps and up, none with an icon of its own.
test("a 4,000-row list asks for the rows near the screen, not for all of them at once", async () => {
  const page = Object.assign(fakePage(), { clientHeight: 800, scrollTop: 0 });
  const list = browse.packageList(page, { tab: "sources", path: [] }, Array.from({ length: 4000 }, (_, i) => row(i)),
    { letters: false, olderCopy: true });
  await wait(800);
  assert.ok(lookups.length <= 15, `${lookups.length} requests when the list opens`);
  const first = list.el.querySelectorAll(".pkg-row")[0];
  assert.equal(first._.version.classList.contains("older"), true, "the rows on screen are marked");
  list.destroy?.();
});

test("dozens of rows with no picture of their own ask the App Store together, not one request each", async () => {
  const before = lookups.length;
  const page = Object.assign(fakePage(), { clientHeight: 2400, scrollTop: 0 });
  const list = browse.packageList(page, { tab: "sources", path: [] },
    Array.from({ length: 40 }, (_, i) => ({ ...row(i), id: `com.noicon${i}`, bundle: `com.noicon${i}`, icon: `https://a.test/${i}.png` })), { letters: false });
  await wait(300);
  for (const r of list.el.querySelectorAll(".pkg-row")) r._.img.onerror?.(); // every picture is dead
  await wait(1000);
  const singles = lookups.length - before;
  assert.ok(singles <= 3, `${singles} requests for 40 rows`);
  list.destroy?.();
});

// B761: Popular sorted by rating asks in the same line. Home draws again as each source lands, so a second big source
// brings new candidates within the same minute.
test("Popular with 4,000 candidates, and 4,000 more, sends one request at a time and at most 15 in the first minute", async () => {
  const { catalog } = await import("../catalog.js");
  const { getParser } = await import("../backend.js");
  const source = (prefix, date) => JSON.stringify({ name: prefix, apps: Array.from({ length: 4000 }, (_, i) => ({
    name: `${prefix} ${i}`, bundleIdentifier: `${prefix}.a${i}`,
    versions: [{ version: "1.0", date, downloadURL: `https://a.test/${i}.ipa` }] })) });
  const before = lookups.length;
  mostAtOnce = 0;
  for (const [prefix, date] of [["com.pop", "2026-01-01"], ["com.newer", "2026-02-01"]]) { // newer ranks first
    await getParser().catalog("loadAlt", [`alt:https://${prefix}.test`, source(prefix, date)]);
    assert.equal((await catalog.partial.popular({ limit: 60 })).length, 60);
  }
  assert.ok(lookups.slice(before).flat().some((id) => id.startsWith("com.newer.")), "the second source was asked about");
  assert.ok(lookups.length <= 15, `${lookups.length} requests in the first minute, the lists' included`);
  assert.equal(mostAtOnce, 1, "requests at once");
});
