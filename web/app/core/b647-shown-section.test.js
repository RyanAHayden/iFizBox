import test from "node:test";
import assert from "node:assert/strict";
import { shownSection } from "./altparse.js";
import { mergeSections, browseSection, knownSections } from "./catalog.js";

test("B647: a section is shown by its plain name, never the Apps wrapper", () => {
  assert.equal(shownSection("Apps (Games)"), "Games");
  assert.equal(shownSection("Apps (Photo & Video)"), "Photo & Video");
  assert.equal(shownSection("Tweaks"), "Tweaks");
  assert.equal(shownSection("Apps (No Section)", "Photo & Video"), "Photo & Video");
  assert.equal(shownSection("Apps (No Section)"), "(No Section)");
  assert.equal(shownSection("", null), "(No Section)");
});

test("B647: an app with a category in any source is not also under No Section", () => {
  const rows = [
    { id: "a~1", name: "A", section: "Apps (Games)", bundle: "com.x.A", kind: "ipa" },
    { id: "a~2", name: "A", section: "Apps (No Section)", bundle: "com.x.a", kind: "ipa" },
    { id: "b", name: "B", section: "Apps (No Section)", bundle: "com.x.b", kind: "ipa" },
  ];
  const known = knownSections(rows);
  assert.equal(browseSection(rows[1], null, known), "Games");
  assert.equal(browseSection(rows[2], null, known), "(No Section)");
  const secs = mergeSections(rows);
  assert.deepEqual(secs.map((s) => [s.name, s.count]), [["Games", 2], ["(No Section)", 1]]);
});
