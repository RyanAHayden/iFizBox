import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createCatalog } from "./catalog.js";
import {
  SECTION_ICONS, PURPOSES, UNKNOWN_ICON, sectionIconName, sectionIconUrl, purposeBadgeUrl, primaryPurpose, packageIcon,
} from "./sectionicons.js";

const APP = fileURLToPath(new URL("../", import.meta.url));

test("every section icon, purpose badge and unknown.png is in icons/sections/", () => {
  assert.equal(SECTION_ICONS.length, 39 + 13); // Cydia's 39 + F577's 13 App Store genres
  for (const n of SECTION_ICONS) assert.ok(existsSync(APP + sectionIconUrl(n)), n);
  for (const p of PURPOSES) assert.ok(existsSync(APP + purposeBadgeUrl(p)), p);
  assert.ok(existsSync(APP + UNKNOWN_ICON));
  assert.ok(existsSync(APP + "icons/sections/README.md"), "the artwork's credit and licence");
});

test("sections map by name as Cydia does: _ to space, Sections.plist, Simplify()", () => {
  assert.equal(sectionIconName("Tweaks"), "Tweaks");
  assert.equal(sectionIconName("Themes (SpringBoard)"), "Themes");
  assert.equal(sectionIconName("Addons (SBSettings)"), "Addons");
  assert.equal(sectionIconName("Terminal_Support"), "Terminal Support");
  assert.equal(sectionIconName("Site-Specific"), "Site-Specific Apps"); // Sections.plist
  assert.equal(sectionIconName("Utilites"), "Utilities");               // Sections.plist's typo fix
  assert.equal(sectionIconName("SBSettings Addons"), "Addons");          // -> Addons (SBSettings) -> Addons
  assert.equal(sectionIconName("[Tweaks]"), "Tweaks");
  assert.equal(sectionIconName("Wallpapers"), "Wallpaper");
  assert.equal(sectionIconUrl("Site-Specific Apps"), "icons/sections/Site-Specific_Apps.png");
  assert.equal(sectionIconUrl("Health and Fitness"), "icons/sections/Health_and_Fitness.png");
});

test("case-insensitive, with common aliases and the bracketed part last", () => {
  assert.equal(sectionIconName("tweaks"), "Tweaks");
  assert.equal(sectionIconName("TWEAK"), "Tweaks");
  assert.equal(sectionIconName("utility"), "Utilities");
  assert.equal(sectionIconName("theme"), "Themes");
  assert.equal(sectionIconName("  text   editors "), "Text Editors");
  assert.equal(sectionIconName("Developer Tools"), "Development");
  assert.equal(sectionIconName("eBooks"), "Books");
  assert.equal(sectionIconName("Apps (Games)"), "Games"); // AltStore's category
  assert.equal(sectionIconName("Libraries"), null);       // Cydia has no icon for it: unknown.png
  assert.equal(sectionIconName("(No Section)"), null);
  assert.equal(sectionIconName(""), null);
  assert.equal(sectionIconName(undefined), null);
});

test("purpose badges: Cydia's first purpose:: tag, its seven only", () => {
  assert.equal(primaryPurpose("role::enduser, purpose::extension, purpose::uikit"), "extension");
  assert.equal(primaryPurpose("role::enduser"), null);
  assert.equal(purposeBadgeUrl("extension"), "icons/sections/purposes/extension.png");
  assert.equal(purposeBadgeUrl("UIKit"), "icons/sections/purposes/uikit.png");
  assert.equal(purposeBadgeUrl("nonsense"), null);
  assert.equal(purposeBadgeUrl(null), null);
});

test("the badge rule: no own icon -> the section icon, no badge; own icon -> the section icon as badge", () => {
  assert.deepEqual(packageIcon({ section: "Tweaks", icon: null }),
    { src: null, local: null, fallback: "icons/sections/Tweaks.png", badge: null, badgeKind: null });
  assert.deepEqual(packageIcon({ section: "Tweaks", icon: "https://r.test/i.png" }),
    { src: "https://r.test/i.png", local: null, fallback: "icons/sections/Tweaks.png", badge: "icons/sections/Tweaks.png", badgeKind: "section" });
  // A section with no icon: unknown.png, and nothing to badge an own icon with.
  assert.deepEqual(packageIcon({ section: "Libraries", icon: "https://r.test/i.png" }),
    { src: "https://r.test/i.png", local: null, fallback: UNKNOWN_ICON, badge: null, badgeKind: null });
  assert.deepEqual(packageIcon({ section: "Libraries" }), { src: null, local: null, fallback: UNKNOWN_ICON, badge: null, badgeKind: null });
  // Cydia's purpose badge wins, own icon or not (PackageCell draws it over whatever icon it has).
  assert.equal(packageIcon({ section: "Tweaks", purpose: "extension" }).badge, "icons/sections/purposes/extension.png");
  assert.equal(packageIcon({ section: "Tweaks", purpose: "extension", icon: "https://r.test/i.png" }).badgeKind, "purpose");
  // F567: file: links are the device's own (local, no web picture); relative ones resolve against the repo's base URL.
  const f = packageIcon({ section: "Tweaks", icon: "file:///Applications/X.app/icon.png" });
  assert.equal(f.src, null);
  assert.equal(f.local, "file:///Applications/X.app/icon.png");
  // B643: still the section's badge (kind "section": packages.css shows it only once the icon is read and drawn)
  assert.equal(f.badge, "icons/sections/Tweaks.png");
  assert.equal(f.badgeKind, "section");
  assert.equal(packageIcon({ icon: "files:///Applications/X Y.app/i.png" }).local, "file:///Applications/X%20Y.app/i.png");
  assert.equal(packageIcon({ icon: "/Applications/X.app/i.png" }).local, "file:///Applications/X.app/i.png");
  const base = "https://r.test/repo/";
  assert.equal(packageIcon({ icon: "icons/a.png" }, { base }).src, "https://r.test/repo/icons/a.png");
  assert.equal(packageIcon({ icon: "../a.png" }, { base }).src, "https://r.test/a.png");
  assert.equal(packageIcon({ icon: "a:b.png" }, { base }).src, "https://r.test/repo/a:b.png");
  assert.equal(packageIcon({ icon: "icons/a.png" }).src, null, "no base: nothing to resolve against");
  assert.equal(packageIcon({ icon: "https://o.test/a.png" }, { base }).src, "https://o.test/a.png");
  assert.equal(packageIcon({ icon: "javascript:alert(1)" }).src, null);
  assert.match(packageIcon({ icon: "javascript:alert(1)" }, { base }).src, /^https:\/\/r\.test\/repo\//, "a scheme is read as a file name");
  assert.equal(packageIcon({ section: "Tweaks", iconUrl: "https://r.test/s.png" }).src, "https://r.test/s.png"); // a stanza
});

test("catalog rows carry the purpose tag for the badge", () => {
  const c = createCatalog();
  c.load("k", [
    "Package: a.tweak\nName: A\nVersion: 1\nSection: Tweaks\nArchitecture: iphoneos-arm64\nTag: role::enduser, purpose::extension\n",
    "Package: b.plain\nName: B\nVersion: 1\nSection: Utilities\nArchitecture: iphoneos-arm64\n",
  ].join("\n"), "https://r.test/", "iphoneos-arm64");
  const rows = c.list("k", "*");
  assert.equal(rows.find((r) => r.id === "a.tweak").purpose, "extension");
  assert.equal(rows.find((r) => r.id === "b.plain").purpose, null);
});

test("F577: the App Store genres Cydia has no icon for map to iFizBox's own SVGs, in every Style", () => {
  const cases = {
    Business: "Business", Finance: "Finance", Lifestyle: "Lifestyle", Medical: "Medical", News: "News",
    Reference: "Reference", Sports: "Sports", Travel: "Travel", Weather: "Weather", Shopping: "Shopping", Kids: "Kids",
    "Food & Drink": "Food_and_Drink", "Magazines & Newspapers": "Magazines",
    "Apps (Food & Drink)": "Food_and_Drink", "food and drink": "Food_and_Drink", "Magazines and Newspapers": "Magazines",
  };
  for (const [section, file] of Object.entries(cases)) {
    assert.equal(sectionIconUrl(section), `icons/sections/${file}.svg`, section);
    assert.ok(existsSync(`${APP}icons/sections/${file}.svg`), file);
  }
  assert.equal(packageIcon({ section: "Travel" }).fallback, "icons/sections/Travel.svg");
  assert.equal(packageIcon({ section: "News", icon: "https://r.test/i.png" }).badge, "icons/sections/News.svg");
  const prev = globalThis.document;
  globalThis.document = { documentElement: { getAttribute: () => "ios5" } };
  try {
    assert.equal(sectionIconUrl("Weather"), "icons/sections/Weather.svg");
    assert.equal(sectionIconUrl("Games"), "icons/sections/ios5/Games.svg");
  } finally { globalThis.document = prev; }
});
