// B643: the corner category badge on every row that shows an app's or package's icon, not only Browse's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { packageIcon } from "../core/sectionicons.js";
import { parseStatus } from "../core/installed.js";
import { badgeCells, appBadgeItem } from "./appbadge.js";

test("B643: an installed package's own icon is a file:/// one; its section's badge still shows", () => {
  const look = packageIcon({ icon: "file:///Applications/X.app/icon.png", section: "Games" });
  assert.equal(look.badgeKind, "section");
  assert.match(look.badge, /Games\.png$/);
  assert.equal(packageIcon({ section: "Games" }).badge, null, "no own icon: the icon is the section icon itself");
});

test("B643: an installed package's Tag purpose is on its row", () => {
  const rows = parseStatus("Package: a\nStatus: install ok installed\nVersion: 1\nTag: purpose::extension, role::enduser\n\n");
  assert.equal(rows[0].purpose, "extension");
});

test("B643: an app row without a section asks for its category by bundle ID", () => {
  assert.deepEqual(appBadgeItem({ kind: "ipa", id: "a.b", section: "" }), { bundleId: "a.b", source: null });
  assert.equal(appBadgeItem({ id: "tweak", section: "Tweaks" }), null);
});

test("B643: badgeCells paints each cell's icon from its category", async () => {
  const painted = [];
  const items = [{ host: "h1", bundleId: "a.b" }, { host: "h2", bundleId: "c.d" }];
  await badgeCells(items, { categories: async () => new Map([["a.b", "Games"]]), paint: (h, n) => painted.push([h, n]) });
  assert.deepEqual(painted, [["h1", "Games"], ["h2", null]]);
});
