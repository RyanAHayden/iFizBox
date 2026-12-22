// B694: the catalog's load right after a refresh takes the JSON the refresh just read, instead of fetching it again.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshAltSource, takeRefreshedText } from "./altstore.js";

const uri = "https://example.test/big.json";
const json = JSON.stringify({ name: "Big", identifier: "test.big", apps: [{ name: "A", bundleIdentifier: "test.a",
  versions: [{ version: "1.0", date: "2026-12-01", downloadURL: "https://example.test/a.ipa", size: 1 }] }] });

test("a refreshed source's text is handed over once, then fetched again", async () => {
  let fetched = 0;
  const backend = { text: async () => { fetched++; return json; } };
  const fields = await refreshAltSource(backend, { uri });
  assert.equal(fields.error, null);
  assert.equal(fetched, 1);
  assert.equal(takeRefreshedText(uri), json);
  assert.equal(takeRefreshedText(uri), null, "taken once");
});

test("a failed or stale refresh hands nothing over", async () => {
  await refreshAltSource({ text: async () => "not json" }, { uri });
  assert.equal(takeRefreshedText(uri), null);
  await refreshAltSource({ text: async () => json }, { uri });
  assert.equal(takeRefreshedText(uri, Date.now() + 11 * 60 * 1000), null, "kept 10 minutes at most");
});
