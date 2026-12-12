// F556: the corner category badge's category and its aliases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeCategory, badgeUrl, listedSections } from "./appbadge.js";
import { sectionIconName } from "./sectionicons.js";

test("F556: AltStore categories and App Store genres map to section icons", () => {
  assert.equal(sectionIconName("photo-video"), "Multimedia");
  assert.equal(sectionIconName("Photo & Video"), "Multimedia");
  assert.equal(sectionIconName("Developer Tools"), "Development");
  assert.equal(sectionIconName("Social Networking"), "Social");
  assert.equal(sectionIconName("games"), "Games");
  assert.equal(sectionIconName("Lifestyle"), "Lifestyle"); // F577: iFizBox's own icons
  for (const g of ["Stickers", "Developer Edition"]) assert.equal(sectionIconName(g), null);
});

test("F556: the source's category first, then other sources, then the App Store's genre", () => {
  assert.equal(badgeCategory({ source: "games", listed: ["Apps (Social)"], genre: "Photo & Video" }), "Games");
  assert.equal(badgeCategory({ source: "other", listed: ["Apps (Games)"], genre: "Social Networking" }), "Games");
  assert.equal(badgeCategory({ listed: ["Apps (Other)"], genre: "Social Networking" }), "Social");
  assert.equal(badgeCategory({ genre: "Lifestyle" }), "Lifestyle");
  assert.equal(badgeCategory({ genre: "Stickers" }), null);
  assert.equal(badgeCategory({}), null);
  assert.equal(badgeUrl("Games"), "icons/sections/Games.png");
  assert.equal(badgeUrl(null), null);
});

test("F556: catalog rows by bundle ID", () => {
  const m = listedSections([{ kind: "ipa", id: "IO.x.hst", section: "Apps (Games)" }, { kind: "deb", id: "x", section: "Tweaks" }]);
  assert.deepEqual(m.get("io.x.hst"), ["Apps (Games)"]);
  assert.equal(m.has("x"), false);
});
