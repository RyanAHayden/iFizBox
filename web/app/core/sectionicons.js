// Package icons like Cydia's (F126): PackageCell in Cydia's MobileCydia.mm (Package -icon, l.2863, and the purpose
// badge, l.5393). The artwork in web/app/icons/sections/ is Cydia's own (Jay Freeman (saurik), GPLv3, from
// git.saurik.com/cydia.git MobileCydia.app/Sections, Purposes and unknown.png). Pure JS, no DOM.
//
//   sectionIconName(section)   -> "Tweaks" | null      the Cydia section icon a section name maps to
//   sectionIconUrl(section)    -> "icons/sections/Tweaks.png" | null
//   purposeBadgeUrl(purpose)   -> "icons/sections/purposes/extension.png" | null (Cydia's 7 purposes only)
//   packageIcon(row)           -> { src, fallback, badge, badgeKind }  what a list row or package page draws:
//     src       the package's own icon URL (http(s)/data), or null
//     local     F567: a file:/// icon on the device (the shell reads it), or null
//     fallback  what shows without it, or when it fails: the section's icon, else UNKNOWN_ICON (Cydia's order;
//               Cydia's file:/// Icon and the source's Default-Icon don't exist on the web)
//     badge     the small icon in the bottom-right corner, or null:
//               1. Cydia: the package's primary purpose (its first `purpose::` tag) -> Purposes/<x>.png;
//               2. F126's brief: a package with its own icon and no purpose badge gets its section's icon, so the
//                  type still shows. Drop it (badgeKind "section") when the own icon fails: the fallback is then
//                  that same section icon.
//     badgeKind "purpose" | "section" | null
//
// Section names are matched the way Cydia does it, then more loosely: `_` -> space and Sections.plist's fixes
// (catalog.js sectionName), Simplify() ("Themes (SpringBoard)" -> "Themes"), case-insensitive, then common aliases
// ("Tweak", "Theme", "Utility", "eBooks"...), then the part in brackets ("Apps (Games)", AltStore's -> Games).

import { sectionName, simpleSection } from "./sections.js";

export const SECTION_ICONS = [
  "Addons", "Administration", "Archiving", "Books", "Carrier Bundles", "Data Storage", "Development", "Dictionaries",
  "Education", "Entertainment", "Fonts", "Games", "Health and Fitness", "Java", "Keyboards", "Localization",
  "Messaging", "Multimedia", "Navigation", "Networking", "Packaging", "Productivity", "Repositories", "Ringtones",
  "Scripting", "Security", "Site-Specific Apps", "Social", "Soundboards", "System", "Terminal Support",
  "Text Editors", "Themes", "Toys", "Tweaks", "Utilities", "Wallpaper", "Widgets", "X Window",
];

// F577: the App Store genres Cydia has no icon for (they showed '?' in Browse). iFizBox's own SVGs, drawn for iFizBox
// in Cydia's section icon style (icons/sections/<file>.svg, 120x120), the same in every Style. Name -> file stem.
export const OWN_SECTION_ICONS = {
  Business: "Business", Finance: "Finance", Lifestyle: "Lifestyle", Medical: "Medical", News: "News",
  Reference: "Reference", Sports: "Sports", Travel: "Travel", Weather: "Weather", "Food & Drink": "Food_and_Drink",
  Shopping: "Shopping", Kids: "Kids", "Magazines & Newspapers": "Magazines",
};
SECTION_ICONS.push(...Object.keys(OWN_SECTION_ICONS));

export const PURPOSES =["commercial", "console", "daemon", "extension", "library", "uikit", "x"];

const ICON_DIR = "icons/sections/";
export const UNKNOWN_ICON = `${ICON_DIR}unknown.png`;
// Concept (iOS 5 era): Cydia 1.1.6's section and purpose icons (git.saurik.com/cydia.git tag v1.1.6), the art Cydia
// drew on iOS 5, redrawn as SVG in icons/sections/ios5/ (sharp at 3x). Read per call, so switching Style redraws.
const ios5 = () => globalThis.document?.documentElement?.getAttribute("data-style") === "ios5";
const dir = () => (ios5() ? `${ICON_DIR}ios5/` : ICON_DIR);
const ext = () => (ios5() ? "svg" : "png");

// Lower-cased names a repo uses for one of the sections above (Sections.plist's own, lower-cased, and common ones).
const ALIASES = {
  tweak: "Tweaks", "system tweaks": "Tweaks", theme: "Themes", theming: "Themes", winterboard: "Themes",
  utility: "Utilities", utilites: "Utilities", util: "Utilities", utils: "Utilities", tools: "Utilities",
  developer: "Development", dev: "Development", "developer tools": "Development", "development tools": "Development",
  "site-specific": "Site-Specific Apps", "site specific apps": "Site-Specific Apps",
  wallpapers: "Wallpaper", ringtone: "Ringtones", ebooks: "Books", ebook: "Books", book: "Books",
  game: "Games", widget: "Widgets", keyboard: "Keyboards", font: "Fonts",
  addon: "Addons", "add-ons": "Addons", "add-on": "Addons", "add ons": "Addons", "app addons": "Addons",
  dictionary: "Dictionaries", "hunspell dictionaries": "Dictionaries",
  repository: "Repositories", repo: "Repositories", repos: "Repositories",
  terminal: "Terminal Support", "text editor": "Text Editors", editors: "Text Editors",
  network: "Networking", "health & fitness": "Health and Fitness", health: "Health and Fitness",
  "carrier bundle": "Carrier Bundles", carrier: "Carrier Bundles", "x11": "X Window", "x windows": "X Window",
  toy: "Toys", "social networking": "Social", media: "Multimedia", music: "Multimedia", video: "Multimedia",
  storage: "Data Storage", archive: "Archiving", archives: "Archiving", admin: "Administration",
  "photo-video": "Multimedia", "photo & video": "Multimedia", "photo and video": "Multimedia", photo: "Multimedia",
  emulators: "Games", emulator: "Games", "developer tools": "Development", "graphics & design": "Multimedia",
  "food and drink": "Food & Drink", food: "Food & Drink", "food & drinks": "Food & Drink",
  magazines: "Magazines & Newspapers", "magazines and newspapers": "Magazines & Newspapers",
  newspapers: "Magazines & Newspapers", "magazine & newspapers": "Magazines & Newspapers",
  kid: "Kids", "kids apps": "Kids", shop: "Shopping", medicine: "Medical",
  script: "Scripting", scripts: "Scripting", localisation: "Localization", "language": "Localization",
};

const BY_LOWER = new Map(SECTION_ICONS.map((n) => [n.toLowerCase(), n]));
const find = (s) => {
  const k = String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return k ? BY_LOWER.get(k) ?? ALIASES[k] ?? null : null;
};

export function sectionIconName(section) {
  const raw = String(section ?? "").replace(/_/g, " ").trim();
  if (!raw) return null;
  const mapped = sectionName(raw); // Sections.plist (exact case, as Cydia)
  const simple = simpleSection(mapped);
  const hit = find(simple) ?? find(sectionName(simple));
  if (hit) return hit;
  const inner = mapped.match(/\(([^()]*)\)\s*$/); // "Apps (Games)" -> Games
  return inner ? find(inner[1]) : null;
}

export function sectionIconUrl(section) {
  const n = sectionIconName(section);
  if (n && OWN_SECTION_ICONS[n]) return `${ICON_DIR}${OWN_SECTION_ICONS[n]}.svg`;
  return n ? `${dir()}${n.replace(/ /g, "_")}.${ext()}` : null;
}

// B656: `url` (a section or purpose icon drawn under another style) as the current style's art; anything else as is.
export function restyleIconUrl(url) {
  const m = /^icons\/sections\/(?:ios5\/)?((?:purposes\/)?[^/]+)\.(?:png|svg)$/.exec(String(url ?? ""));
  if (!m || Object.values(OWN_SECTION_ICONS).includes(m[1]) || m[1] === "unknown") return url;
  return `${dir()}${m[1]}.${ext()}`;
}

export function purposeBadgeUrl(purpose) {
  const p = String(purpose ?? "").trim().toLowerCase();
  return PURPOSES.includes(p) ? `${dir()}purposes/${p}.${ext()}` : null;
}

// Cydia's primaryPurpose: the first `purpose::` tag of a Tag field ("purpose::extension, role::enduser").
export function primaryPurpose(tag) {
  for (const t of String(tag ?? "").split(",")) {
    const s = t.trim();
    if (s.startsWith("purpose::")) return s.slice(9) || null;
  }
  return null;
}

// F567: a package's Icon as Cydia takes it. http(s) and data: links are the picture; a link relative to its repo
// resolves against `base` (the repo's base URL, when the row doesn't carry it resolved already); a file: link is an
// icon on the device (an installed app's own): `local` is its file:/// URL, for the native shell to read (the jailbreak
// build, backend.localIconBytes); the picture is null, so the section icon shows where it can't be read.
export function packageIcon(row, { base = null } = {}) {
  let own = String(row?.icon ?? row?.iconUrl ?? "").trim();
  let local = null;
  const file = own.match(/^files?:+\/*(.*)$/i);
  if (file) { local = `file:///${file[1].replace(/ /g, "%20")}`; own = ""; }
  else if (own.startsWith("/")) { local = `file:///${own.replace(/^\/+/, "").replace(/ /g, "%20")}`; own = ""; }
  else if (own && !/^(https?:|data:)/i.test(own) && base && /^https?:\/\//i.test(base)) {
    try { own = new URL(/^[a-z][a-z0-9+.-]*:/i.test(own) ? `./${own}` : own, base).href; } catch { own = ""; }
  }
  const src = /^(https?:\/\/|data:image\/)/i.test(own) ? own : null;
  const section = sectionIconUrl(row?.section);
  const purpose = purposeBadgeUrl(row?.purpose);
  const badge = purpose ?? ((src || local) && section) ?? null; // B643: an installed package's own icon is a file: one
  return { src, local, fallback: section ?? UNKNOWN_ICON, badge, badgeKind: purpose ? "purpose" : badge ? "section" : null };
}

// B595: what an app's icon tile shows without its picture (none, not loaded yet, or failed): the section icon of its
// AltStore category when that maps, else the unknown section icon. The picture draws over it.
export function appIconFallback(category) {
  return packageIcon({ section: category }).fallback;
}

// The same as a CSS background for a tile, and set on a tile element.
export const appIconBackground = (category) => `url("${appIconFallback(category)}") center / cover no-repeat`;
export function setAppIconBackground(box, category) {
  box.style.backgroundImage = `url("${appIconFallback(category)}")`;
  box.style.backgroundSize = "cover";
  box.style.backgroundPosition = "center";
}
