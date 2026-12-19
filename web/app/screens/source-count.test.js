// B676: an app source's Sources badge and its page's All Apps agree (what the catalog lists), and the page says how
// many apps Newest Copy Only hides.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog, ALL } from "../core/catalog.js";
import { ALL_SOURCES } from "../core/sourcefilters.js";
import { hiddenCopiesNote, countText } from "./source-count.js";

const A = "alt:https://a.dev/repo.json";
const B = "alt:https://b.dev/repo.json";
const app = (name, id, version) => ({ name, bundleIdentifier: id, versions: [{ version, downloadURL: `https://x.dev/${id}-${version}.ipa` }] });
const feed = (name, apps) => JSON.stringify({ name, apps });

function rig(filters = {}) {
  const c = createCatalog();
  c.setFilters(filters);
  // A holds a (1.0), b (1.0) and c; B holds a at 2.0
  c.loadAlt(A, feed("A", [app("Aa", "com.x.a", "1.0"), app("Bb", "com.x.b", "1.0"), app("Cc", "com.x.c", "1.0")]), null, null);
  c.loadAlt(B, feed("B", [app("Aa", "com.x.a", "2.0")]), null, null);
  return c;
}

test("Newest Copy Only: the page lists what the badge shows, and `older` counts the one left out", () => {
  const c = rig();
  const stored = 3; // parsed.apps.length, what the badge showed
  const s = c.sections(A);
  assert.equal(c.list(A, ALL).length, 2);
  assert.equal(s.total, 2, "badge = All Apps");
  assert.equal(s.older, 1);
  assert.equal(stored - s.total, s.older, "the stored count minus the hidden ones is the badge");
  assert.equal(c.sections(B).older ?? 0, 0);
});

test("Newest Copy Only off: the full count and nothing hidden", () => {
  const c = rig({ [ALL_SOURCES]: { dupes: false } });
  const s = c.sections(A);
  assert.equal(s.total, 3);
  assert.equal(s.older ?? 0, 0);
  assert.equal(hiddenCopiesNote(s.older), null);
});

test("the footer says how many are hidden and why; none, no footer", () => {
  assert.equal(hiddenCopiesNote(1), "1 app is hidden because another source has a newer version.");
  assert.equal(hiddenCopiesNote(17), "17 apps are hidden because another source has a newer version.");
  assert.equal(hiddenCopiesNote(0), null);
  assert.equal(hiddenCopiesNote(undefined), null);
});

test("counts get a thousands separator, as the badge has", () => {
  assert.equal(countText(3100), (3100).toLocaleString());
  assert.equal(countText(3100).length, 5);
});
