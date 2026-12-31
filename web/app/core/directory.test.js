// Find Sources' list (core/directory.js), from made-up sources. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadDirectory, directory, rowsFor, names, stars, ago, sortSources, sortApps, find, DIRECTORY_PATH } from "./directory.js";

const app = (n, b, t = "2026-01-01", d = "") => ({ n, b, d, i: "", t });
const entry = (name, more) => ({ url: `https://${name.toLowerCase()}.test/apps.json`, name, first: "2026-01-01", upd: "2026-01-01",
  stars: null, count: 1, apps: [app("Tube", "com.x.tube")], ...more });
const ALPHA = entry("Alpha", { first: "2026-03-01", stars: 5, count: 2, apps: [app("Tube", "com.x.tube", "2026-02-01"), app("Notes", "com.x.notes")] });
const BETA = entry("Beta", { upd: "2026-05-01", stars: 1200, count: 2, apps: [app("Tube", "com.x.tube", "2026-05-01"), app("Paint", "com.x.paint", null, "Draw things")] });

const asked = [];
const answers = [];
const inits = [];
globalThis.fetch = async (url, init) => { asked.push(url); inits.push(init); return answers.shift()(); };
const ok = (body) => () => ({ ok: true, json: async () => body });

test("offline, missing or not a list is an empty list, asked again next time", async () => {
  answers.push(() => { throw new TypeError("offline"); }, () => ({ ok: false, status: 404 }), ok({ no: 1 }));
  for (let i = 0; i < 3; i++) assert.deepEqual(await loadDirectory(), []);
  assert.equal(asked.length, 3);
  assert.ok(asked.every((u) => u.endsWith(DIRECTORY_PATH)));
});

test("an empty list is asked again, and never taken from the phone's cache unchecked", async () => {
  answers.push(ok([]), ok([]));
  for (let i = 0; i < 2; i++) assert.deepEqual(await loadDirectory(), []);
  assert.equal(asked.length, 5);
  assert.ok(inits.every((i) => i.cache === "no-cache"));
});

test("the server's list is read once; entries with no web URL or no apps are dropped", async () => {
  answers.push(ok([ALPHA, BETA, entry("Empty", { apps: [] }), entry("File", { url: "file:///etc/passwd" }), null]));
  await loadDirectory();
  await loadDirectory();
  assert.equal(asked.length, 6);
  assert.deepEqual(directory().map((s) => s.name), ["Alpha", "Beta"]);
});

test("rows mark the sources already added", () => {
  const rows = rowsFor([{ key: `alt:${BETA.url}`, uri: BETA.url }]);
  assert.deepEqual(rows.map((r) => [r.label, r.added, r.key]), [["Alpha", false, `alt:${ALPHA.url}`], ["Beta", true, `alt:${BETA.url}`]]);
});

test("sorting and searching", () => {
  const rows = rowsFor([]);
  const labels = (r) => r.map((x) => x.label);
  assert.deepEqual(labels(sortSources(rows, "new")), ["Alpha", "Beta"]);
  assert.deepEqual(labels(sortSources(rows, "updated")), ["Beta", "Alpha"]);
  assert.deepEqual(labels(sortSources(rows, "popular")), ["Beta", "Alpha"]);
  // one row an app, from the first source in the order shown
  assert.deepEqual(sortApps(rows, "updated", 3).map((x) => `${x.app.n} ${x.row.label}`), ["Tube Beta", "Notes Alpha", "Paint Beta"]);
  assert.deepEqual(sortApps(rows, "new", 1).map((x) => x.row.label), ["Alpha"]);
  assert.deepEqual(find(rows, "draw").apps.map((x) => x.app.n), ["Paint"]);
  assert.deepEqual(labels(find(rows, "beta.test").sources), ["Beta"]);
});

test("the words for a row", () => {
  assert.equal(names(ALPHA), "Tube, Notes");
  assert.equal(names({ count: 5, apps: [app("A"), app("B"), app("C")] }), "A, B, C and 2 more");
  assert.equal(names({ count: 1, apps: [app("A", "a", "", "One thing")] }), "One thing");
  assert.deepEqual([1, 12, 1200, 12000].map(stars), ["1 star", "12 stars", "1.2k stars", "12k stars"]);
  const now = Date.parse("2026-06-01T12:00:00Z");
  assert.deepEqual(["", "2026-06-01", "2026-05-31", "2026-05-25", "2026-05-01", "2026-01-01", "2023-06-01"].map((d) => ago(d, now)),
    ["", "today", "yesterday", "7 days ago", "4 weeks ago", "5 months ago", "3 years ago"]);
});
