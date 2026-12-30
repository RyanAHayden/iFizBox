// The package catalog: every source's packages for this device's architecture, grouped into Cydia's sections,
// merged across sources ("All Sources") and searchable. Pure JS, no DOM, no I/O: core/worker.js holds one
// catalog and answers the UI's questions (core/parser.js `catalog(op, args)`), so parsing, grouping and search
// stay off the UI thread. Cydia's rules followed here: docs/cydia.md "Sections and section icons".
//
//   const c = createCatalog();
//   c.load(key, packagesText, root, arch)  -> number of packages kept
//   c.sections(key | "*")                  -> { total, sections: [{ name, count }] }
//   c.sections(key, { hidden: true })      -> every section, hidden ones too, each with `hidden` (edit mode)
//   c.setHidden(names)                     -> Section Visibility: these sections drop out of sections, list,
//                                             search and author (and so Changes); package() and has() still see them
//   c.setHiddenAuthors(names)              -> Hide by Author (F104, Zebra's filters): packages whose Author or
//                                             Maintainer is one of these drop out like hidden sections' (author()
//                                             still lists them, so the author page can show them again)
//   c.setBlocked(ids)                      -> Block (F226): these package ids drop out like hidden sections'
//                                             (author() too); package() and upgrades() still see them
//   c.list(key | "*", section | "*")       -> [row], sorted by name ("*": All Sources / All Packages)
//   c.search(query)                        -> [row], best matches first (any non-blank query)
//   c.author(name)                         -> [row]: every package whose Author or Maintainer is `name`; what
//                                             can't work on the device is kept, marked { misfit: true, why }
//   c.package(id, key | "*")               -> { stanza, key, others: [{ key, version }] } or null; a package
//                                             no source carries but dpkg has installed comes from its status
//                                             stanza: { stanza, key: null, row, others: [], installedOnly: true }
//   c.history(id, key | "*")               -> Version History (F29): { kind: "apt", id, name, versions:
//                                             aptVersionList } or { kind: "ipa", id, name, key, sourceUrl,
//                                             versions: altVersionList }; null when unknown
//   c.versions(keys?)                      -> [[key, id, version]] for every source, or `keys`' (Changes, core/changes.js)
//   c.row(id, key)                         -> that source's row for id (Newest Copy Only aside), or null
//   c.categories()                         -> Browse (F46): [{ name, count }] in BROWSE_CATEGORIES order, empty
//                                             ones and (Not Jailbroken) tweak categories left out
//   c.browse(category)                     -> [row] in that Browse category, sorted by name
//   c.popular({ limit, ratings, installs, store }) -> [row] in rankPopular's tiers (stars given here, `ratings`
//                                             { id: [average, count] }; installs; App Store stars, `store`, by bundle
//                                             ID; the rest), each with `sources` (how many list it)
//   c.storeCandidates(limit)               -> F455: the bundle IDs popular's `store` is asked for
//   c.collection(id)                       -> F154: [row] in Browse's collection `id` (COLLECTIONS)
//   c.refine(rows, { section, source, installed, price, sort }) -> F426b: a list's [row] filtered with search()'s
//                                             filters (no query) and sorted: "name", "newest" (the date popular()
//                                             ranks by; undated last), "popular" (most sources first); no sort keeps
//                                             the list's own order
//   c.roulette({ per })                    -> F154: Tweak Roulette's pool, [{ label, icon, rows }] (roulettePool)
//   c.aptProblems(aptOutput)              -> N4: explainApt over the same index as deps (the Confirm sheet)
//   c.queueInfo([id])                      -> N4: { id: { name, restart, kind } } for the queue's packages (F151: kind)
//   c.runInfo([{ id, version }])           -> F234: { id: { name, debUrl, sha256, md5sum, size, depends, preDepends },
//                                             installed: { name: version } } for the queue run (core/installrun.js)
//   c.deps(id, key | "*")                  -> F18 (core/deps.js explain): { ok, problems, targets } for an APT
//                                             package, against every source and the installed list; null if unknown
//   c.setInstalled(statusText)             -> number of installed packages (dpkg's status file, core/installed.js)
//   c.installed()                          -> [row] installed, sorted by name, each with `installed` (its version)
//                                             and `size` (F104: Installed-Size in bytes, or null)
//   c.upgrades(holds, { dpkgHolds })       -> { available: [row], ignored: [row] } (Changes, core/installed.js)
//   c.loadAlt(key, json, ios, format, hide) -> an AltStore source (F9, core/altstore.js): each app a row, its
//                                             candidate the newest version iOS `ios` runs; apps none runs on left out,
//                                             and (F178) apps whose bundle ID is in `hide`
//   c.altSource(key)                       -> the AltStore source's page data: { name, tintColor, headerURL, news,
//                                             featured: [row], ... } or null
//   c.setDevice(device, { filter })        -> "Works on my phone" (F17, core/compat.js): every row gets `compat`,
//                                             its code for `device`; with filter on (the default) rows that can't
//                                             work drop out of sections, list, search and author like hidden ones.
//                                             A device with jailbreak "none" (F37, Not Jailbroken) sees AltStore
//                                             sources only: APT sources' packages drop out of everything, filter or
//                                             not (lists, Search, package pages, installed rows and upgrades)
//   c.setFilters(stored, { lite })         -> Source Filters (F382, core/sourcefilters.js): each row's own source
//                                             decides (All Sources' choices unless changed there) whether old,
//                                             unknown-iOS, paid and (lite) rootful-only tweaks drop out of sections,
//                                             list, search and author like hidden ones; a source's Works on My Phone
//                                             overrides setDevice's filter for its rows; Newest Copy Only leaves a
//                                             package out of a source's own list when another source has it newer.
//                                             package() and upgrades() still see everything
//   c.setIpaInfo(map)                      -> F160: { downloadURL: info } read from IPAs on this device (core/ipainfo.js);
//                                             merged into what is kept, and apps whose candidate is one of them are
//                                             judged with it (the source's own range wins, unless the IPA's own
//                                             MinimumOSVersion is higher: ipainfo.js ipaRaises). Returns how many are kept
//   c.setTweakVerdicts(map)                -> B377: { "id@version": true|false|null }, merged: true drops that Tweak
//                                             Source tweak (for iOS itself, or refused) from App Tweaks, Search,
//                                             Sections' counts and its source's list; false (it works) lists it; null
//                                             takes the verdict back. -> how many dropped. B391: one with no verdict is
//                                             listed only when its name or description mentions a known app or one of
//                                             the user's
//   c.setTweakKnown({ apps, held, worked }) -> B391: the user's apps { bundleId: name }, the package ids an app already
//                                             has (always listed) and those this phone found to work (listed while
//                                             their version has no verdict of its own)
//   c.shows(id, key)                       -> whether a Tweak Source's list has it (its banner shows then); any other
//                                             source: whether it has the package
//
// A row is the slim record lists draw: { id, name, short, version, section, icon, key, author, compat, purpose }.
import { parseControl, description, resolveFilename, resolveIcon, matchesArch, compareVersions, DEFAULT_ARCH, parseRelations } from "./apt.js";
import { parseStatus, installedStanzas, findUpgrades } from "./installed.js";
import { compat, compatCode, isIncompatible, normalizeDevice, needText } from "./compat.js";
import { parseSource, appStanza, isAltKey, runsOn, installOptions, signableApp, sameEntry, compareOS } from "./altstore.js";
import { depIndex, explain, explainApt } from "./deps.js";
import { withIpaInfo, withKnownPlatforms, tvHintUrls } from "./ipainfo.js";
import { githubDownload } from "./github.js"; // F650
import { IdMap, IdSet, sameId } from "./apt.js"; // B407: package names compare ignoring case
import { needsRestart } from "./queue.js";
import { ratingOf, compareRatings, isStoreName } from "./sections.js"; // F450, F457
import { packageKind } from "./progress.js";
import { injectableFromFields, hintMatcher } from "./tweakfields.js"; // F302; C32: not tweaks.js, which pulls unpack.js in
import { NO_SECTION, sectionName, simpleSection, parseAuthor, compareNames, SECTION_GROUPS, sectionGroup, APP_TWEAKS } from "./sections.js";
import { SECTION_ICONS, sectionIconName } from "./sectionicons.js"; // B629
import { normalizeFilters, resolveFilters, filterOn, ALL_SOURCES, isOldPackage, isUnknownIos, isAppTweak } from "./sourcefilters.js"; // F382

export const ALL = "*";

// C36: the section, author and name helpers live in core/sections.js (installed.js needs them, and importing them
// from here made an import cycle); re-exported so the catalog's callers keep importing them from here.
export { NO_SECTION, sectionName, simpleSection, parseAuthor, compareNames, SECTION_GROUPS, sectionGroup, APP_TWEAKS };

const tagsOf = (st) => String(st.tag ?? "").split(",").map((t) => t.trim()).filter(Boolean);

// Cydia hides packages tagged cydia::obsolete and those whose role:: isn't enduser, hacker or developer.
export function isVisible(st) {
  for (const t of tagsOf(st)) {
    if (t === "cydia::obsolete") return false;
    if (t.startsWith("role::") && !["role::enduser", "role::hacker", "role::developer"].includes(t)) return false;
  }
  return true;
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

// Cydia's package-list index: the uppercased first letter, or "#" for anything else.
export function indexLetter(name) {
  const c = String(name ?? "").trim().charAt(0).toUpperCase();
  return /\p{Lu}/u.test(c) ? c.normalize("NFD").charAt(0) : "#";
}

function makeRow(st, key) {
  const name = st.name || st.package;
  const author = parseAuthor(st.author)?.name ?? "";
  const maint = parseAuthor(st.maintainer)?.name ?? "";
  const desc = description(st);
  return {
    id: st.package, name, short: desc.short, version: st.version ?? "", section: sectionName(st.section),
    icon: st.iconUrl ?? null, key, author: author || maint, paid: tagsOf(st).includes("cydia::commercial"),
    kind: st.kind === "ipa" ? "ipa" : undefined, purpose: purposeOf(st),
    ...(st.kind === "ipa" && st.ipa?.bundleIdentifier ? { bundle: String(st.ipa.bundleIdentifier) } : {}), // F514: for the App Store's version
    tvos: st.ipa?.versions?.length && st.ipa.versions.every((v) => v.platform === "tvos") ? true : undefined, // F473: the source says tvOS: a badge
    // search fields, lower-cased once at load; dropped before rows leave the worker
    _hay: [name, st.package, desc.short, desc.long, author, maint].join("\n").toLowerCase(),
    _n: name.toLowerCase(), _id: st.package.toLowerCase(), _a: author.toLowerCase(), _m: maint.toLowerCase(),
    // F382: what the Source Filters test, worked out once at load (core/sourcefilters.js)
    _old: isOldPackage(st), _unk: isUnknownIos(st), _app: isAppTweak(st),
  };
}

// F126: Cydia's primaryPurpose (the first purpose:: tag), for the corner badge (core/sectionicons.js).
const purposeOf = (st) => tagsOf(st).find((t) => t.startsWith("purpose::"))?.slice(9) || null;

// `guess` (B391): the apps a Tweak Source's tweak with no verdict mentions, there only when it mentions one.
const slim = ({ id, name, short, version, section, icon, key, author, compat, paid, kind, purpose, tvos, tv, tvGithub, bundle, jailbreakOnly, _guess }) => ({ id, name, short, version, section, icon, key, author, compat, paid, kind, purpose,
  ...(jailbreakOnly ? { jailbreakOnly, why: JAILBREAK_WHY } : {}), // F667
  ...(tvGithub ? { tvGithub } : {}), // F650: that build is one the source left out
  ...(bundle ? { bundle } : {}), // F514
  ...(tvos ? { tvos } : {}), // F473
  ...(tv ? { tv } : {}), // F624a
  ...(_guess?.length ? { guess: _guess } : {}) });
// F667: a jailbreak-only tweak's row says so (screens/browse.js draws it as Search's exact misfit).
const JAILBREAK_WHY = "Needs a jailbroken iPhone";

// A section filter value -> a row test: "group:Tweaks" (sectionGroup), a section's name, or null/"*" for any.
function sectionTest(section) {
  if (section == null || section === "" || section === ALL) return null;
  const s = String(section);
  if (s.startsWith("group:")) { const g = s.slice(6); return (r) => sectionGroup(r.section) === g; }
  return (r) => r.section === s;
}

// ---- Browse (F46) ------------------------------------------------------------------------------------------

// Home's Browse: AltStore app categories and APT sections merged into one short list. A row's category comes from
// its section: AltStore's "Apps (Games)" by the category inside, an APT section by its full lower-cased name, then
// by its simple name ("Themes (SpringBoard)" -> themes). APT sections with no category here (Libraries, System
// packages, Packaging...) stay out of Browse; All Packages still lists them.
export const BROWSE_CATEGORIES = ["Games", "Emulators", "Entertainment", "Photo & Video", "Social", "Lifestyle",
  "Utilities", "Developer", "Themes", "Tweaks", "Other", "(No Section)"];
// Categories only a jailbroken phone can install: hidden while Not Jailbroken (F37).
const JAILBREAK_CATEGORIES = new Set(["Themes", "Tweaks"]);
const BROWSE_OF = {
  games: "Games", game: "Games", emulators: "Emulators", emulator: "Emulators",
  entertainment: "Entertainment", multimedia: "Entertainment", books: "Entertainment", music: "Entertainment",
  "photo & video": "Photo & Video", social: "Social", messaging: "Social", lifestyle: "Lifestyle",
  utilities: "Utilities", productivity: "Utilities", networking: "Utilities", navigation: "Utilities",
  developer: "Developer", development: "Developer", "terminal support": "Developer", scripting: "Developer",
  administration: "Developer",
  themes: "Themes", theme: "Themes", wallpaper: "Themes", fonts: "Themes", ringtones: "Themes",
  tweaks: "Tweaks", addons: "Tweaks", widgets: "Tweaks", keyboards: "Tweaks",
  other: "Other", apps: "Other",
};
// Neither AltStore nor APT has an emulator category: a game, utility or app whose name or subtitle says
// "emulator" (or "emulation") goes under Emulators instead.
const EMULATED = new Set(["Games", "Utilities", "Entertainment", "Other"]);
const EMULATOR_WORD = /\bemulat(?:or|ors|ion)\b/i;

// A row ({ section, name, short }) -> its Browse category, or null when it has none.
export function browseCategory(row) {
  const s = String(row?.section ?? "").trim().toLowerCase();
  const inner = s.match(/^apps \((.*)\)$/);
  if (inner && inner[1] === "no section") return "(No Section)"; // an AltStore app whose source gives no category
  const cat = BROWSE_OF[inner ? inner[1] : s] ??(inner ? "Other" : BROWSE_OF[simpleSection(s)]) ?? null;
  if (cat && EMULATED.has(cat) && (EMULATOR_WORD.test(row.name ?? "") || EMULATOR_WORD.test(row.short ?? ""))) return "Emulators";
  return cat;
}

// Rows -> the Browse list: [{ name, count }] in BROWSE_CATEGORIES order, empty ones left out, and Themes and
// Tweaks too unless `jailbroken`.
export function mergeCategories(rows, { jailbroken = true } = {}) {
  const counts = new Map();
  for (const r of rows) {
    const c = browseCategory(r);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return BROWSE_CATEGORIES.filter((c) => counts.has(c) && (jailbroken || !JAILBREAK_CATEGORIES.has(c)))
    .map((name) => ({ name, count: counts.get(name) }));
}

// B629: Browse's sections are the section icons' (core/sectionicons.js, both eras), in their order. A row's section is
// the icon it maps to ("Apps (Social Networking)" -> Social, "Emulators" -> Games); a section with no icon keeps its own
// name (it shows with the unknown icon), so no package or app drops out. `genres`: { bundle ID, lower case: App Store
// genre } for apps whose source gives no category; the source's own category wins.
const EMULATED_SECTIONS = new Set(["Games", "Utilities", "Entertainment"]);
// B647: { bundle ID, lower case: the first real category any copy of the app has } over `rows`: an app with a category
// anywhere is never also listed under No Section.
export function knownSections(rows) {
  const known = new Map();
  for (const r of rows) {
    const b = String(r?.bundle ?? "").toLowerCase();
    const s = sectionName(r?.section);
    if (b && !known.has(b) && s !== NO_SECTION && !/^apps \(no section\)$/i.test(s)) known.set(b, s);
  }
  return known;
}
export function browseSection(row, genres = null, known = null) {
  const raw = sectionName(row?.section);
  let section = raw;
  if (/^apps \(no section\)$/i.test(raw)) {
    // B647: another copy of the app (same bundle ID, from another source) has a category: this one is listed there too.
    const other = known?.get(String(row?.bundle ?? "").toLowerCase());
    const g = other ?? genres?.[String(row?.bundle ?? "").toLowerCase()];
    if (!g) return NO_SECTION;
    section = other ? other : `Apps (${g})`;
  } else if (raw === NO_SECTION) return NO_SECTION;
  let name = sectionIconName(section);
  if (!name) {
    const inner = section.match(/^Apps \((.*)\)$/i);
    name = inner ? inner[1].trim() : simpleSection(section);
    name = name.charAt(0).toUpperCase() + name.slice(1);
  }
  if (EMULATED_SECTIONS.has(name) && (EMULATOR_WORD.test(row?.name ?? "") || EMULATOR_WORD.test(row?.short ?? ""))) return "Games";
  return name;
}

// Rows -> [{ name, count }]: the icon sections in SECTION_ICONS order, then the others by name, No Section last.
// Themes and Tweaks are left out unless `jailbroken`.
const sectionRank = (n) => (n === NO_SECTION ? 2 : SECTION_ICONS.includes(n) ? 0 : 1);
export function mergeSections(rows, { jailbroken = true, genres = null } = {}) {
  const counts = new Map();
  const known = knownSections(rows);
  for (const r of rows) {
    const c = browseSection(r, genres, known);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const rank = sectionRank;
  return [...counts.keys()].filter((c) => jailbroken || !JAILBREAK_CATEGORIES.has(c))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? SECTION_ICONS.indexOf(a) - SECTION_ICONS.indexOf(b) : a.localeCompare(b)))
    .map((name) => ({ name, count: counts.get(name) }));
}

// Popular: [{ row, sources, date, rating, installs }] -> rows, in tiers (F452): 1) more than MIN_TIER ratings here
// (`rating`, core/sections.js ratingOf), by average then count; 2) more than MIN_TIER installs (the review server's
// count), the most installed first; 3) IPA apps with an App Store rating (F455; `store` { avg, count }; popular() gives it
// only to an app named as the App Store names it, F457), by average
// then count; 4) the rest. Within a tier, ties (and all of tier 4): rated here first (F450), then by how many sources
// list them, then the newest update (`date`, epoch ms; AltStore versions carry one, APT packages don't), then by
// name. At most `limit`.
export const MIN_TIER = 5;
const tierOf = (i) => (Number(i.rating?.count) > MIN_TIER ? 1 : Number(i.installs) > MIN_TIER ? 2 : i.store ? 3 : 4);
export function rankPopular(items, limit = 50) {
  return [...items].sort((a, b) => tierOf(a) - tierOf(b) || (tierOf(a) === 2 ? Number(b.installs) - Number(a.installs) : 0)
    || (tierOf(a) === 3 ? compareRatings(a.store, b.store) : 0)
    || compareRatings(a.rating, b.rating) || b.sources - a.sources
    || (b.date ?? 0) - (a.date ?? 0) || compareNames(a.row, b.row)).slice(0, limit);
}

// ---- Browse's lists (F124) ----------------------------------------------------------------------------------

// Browse's Cydia-style lists, in the order its page shows them, before the categories. `jailbreak`: only where the
// phone is jailbroken (Settings > Device; Not Jailbroken lists apps only, F37).
export const BROWSE_LISTS = [
  { id: "new", title: "New" },
  { id: "updated", title: "Recently Updated" },
  { id: "popular", title: "Popular" },
  { id: "featured", title: "Featured" },
  { id: "free-apps", title: "Free Apps", free: "apps" },
  { id: "free-tweaks", title: "Free Tweaks", free: "tweaks", jailbreak: true },
  { id: "free-themes", title: "Free Themes", free: "themes", jailbreak: true },
];
export const browseList = (id) => BROWSE_LISTS.find((l) => l.id === id) ?? null;
export const browseListsFor = (jailbroken = true) => BROWSE_LISTS.filter((l) => jailbroken || !l.jailbreak);

// New and Recently Updated: how many days back they reach, and how many rows each keeps.
export const FRESH_DAYS = 30;
const FRESH_LIMIT = 100;

// The Changes tab's records (core/changes.js: { id, version, first, date? }) and the catalog's rows (All Sources,
// one per id, the candidate version) -> { new: [row], updated: [row] }, each row with `seen` (epoch ms) and
// `change`. Times as the Changes tab counts them (core/changes.js dayGroups): a version's own date where the
// source gives one (AltStore versions[]), else the refresh that first saw it; undated records from the first
// refresh are the archive, never new. A row is new when its candidate is the first version ever seen of it, and
// updated when an older one came before. Newest first (rows keep their order on a tie), the last `days` only.
export function freshLists(records, rows, { now = Date.now(), days = FRESH_DAYS, limit = FRESH_LIMIT } = {}) {
  let baseline = Infinity;
  for (const r of records) if (r.date == null && r.first < baseline) baseline = r.first;
  const times = new Map(); // id -> { first, byVersion: version -> earliest counted time }
  for (const r of records) {
    const t = r.date ?? r.first;
    let p = times.get(r.id);
    if (!p) times.set(r.id, (p = { first: t, byVersion: new Map() }));
    if (t < p.first) p.first = t;
    if (r.date == null && r.first === baseline) continue;
    const v = p.byVersion.get(r.version);
    if (v === undefined || t < v) p.byVersion.set(r.version, t);
  }
  const from = now - days * 86400000;
  const out = { new: [], updated: [] };
  rows.forEach((row, i) => {
    const p = times.get(row.id);
    const at = p?.byVersion.get(row.version ?? "");
    if (at === undefined || at < from) return;
    const change = at > p.first ? "updated" : "new";
    out[change].push([{ ...row, change, seen: Math.min(at, now) }, i]);
  });
  const order = (list) => list.sort((a, b) => b[0].seen - a[0].seen || a[1] - b[1]).slice(0, limit).map(([r]) => r);
  return { new: order(out.new), updated: order(out.updated) };
}

// Free Apps / Tweaks / Themes: a row's kind for those lists. Apps are AltStore apps (IPAs) and APT packages in an
// app section; Tweaks and Themes are Browse's categories of those names.
export function freeKind(row) {
  if (row?.kind === "ipa" || sectionGroup(row?.section ?? "") === "Apps") return "apps";
  const c = browseCategory(row);
  return c === "Tweaks" ? "tweaks" : c === "Themes" ? "themes" : null;
}

// ---- Browse, rebuilt (F154) ---------------------------------------------------------------------------------

// The local calendar day `t` falls on, "2026-11-18": the Tweak of the Day and Roulette's streak count by it.
export function dayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The day before "2026-11-18" ("2026-11-17"), by the calendar (DST-safe).
export function dayBefore(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  return dayKey(new Date(y, m - 1, d - 1, 12).getTime());
}

// FNV-1a over a string: the same number on every device and every load, so a day picks the same package everywhere.
function hash32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// Tweak of the Day: one of `rows` for `day` (dayKey), the same all day whatever order the rows come in (each id
// once, sorted, then the day's hash picks one). Null for no rows.
export function dailyPick(rows, day = dayKey()) {
  const byId = new Map();
  for (const r of rows ?? []) if (r?.id && !byId.has(r.id)) byId.set(r.id, r);
  const ids = [...byId.keys()].sort();
  return ids.length ? byId.get(ids[hash32(`ifizbox:${day}`) % ids.length]) : null;
}

// What a build's Browse is about: tweaks and themes where the phone is jailbroken, else apps (F37).
export const browseKind = (row, jailbroken = true) => {
  const k = freeKind(row);
  return jailbroken ? k === "tweaks" || k === "themes" : k === "apps";
};

const lowSimple = (row) => simpleSection(String(row?.section ?? "").trim().toLowerCase());
const says = (row, re) => re.test(`${row?.name ?? ""}\n${row?.short ?? ""}`);

// Browse's Collections: each a filtered list (browse/collection:<id>) by section and the words in a row's name or
// short description. `icon`: a file in icons/sections. `jailbreak`: the jailbroken build's four; the others are
// the apps builds' (sideload, the website while Not Jailbroken).
export const COLLECTIONS = [
  // Themes (user 2026-11-18: Home's Themes tile moved here): the Themes sections Home's tile opened.
  { id: "themes", title: "Themes", subtitle: "Icons, looks and SpringBoard themes", icon: "Themes", jailbreak: true,
    test: (r) => lowSimple(r) === "themes" },
  { id: "lock-screen", title: "Lock Screen", subtitle: "Clocks, music and notifications", icon: "Widgets", jailbreak: true,
    test: (r) => lowSimple(r) === "widgets" || says(r, /\block ?screen|lockscreen|cover ?sheet|notification/i) },
  { id: "home-screen", title: "Home Screen", subtitle: "Layouts, docks and icon effects", icon: "Tweaks", jailbreak: true,
    test: (r) => browseCategory(r) === "Tweaks" && says(r, /home ?screen|springboard|\bdock\b|\bicons?\b|folder|page/i) },
  { id: "keyboard", title: "Keyboard", subtitle: "Swipes, sounds and layouts", icon: "Keyboards", jailbreak: true,
    test: (r) => lowSimple(r) === "keyboards" || says(r, /keyboard/i) },
  { id: "make-it-yours", title: "Make It Yours", subtitle: "Fonts, wallpapers and sounds", icon: "Wallpaper", jailbreak: true,
    test: (r) => ["wallpaper", "fonts", "ringtones"].includes(lowSimple(r)) },
  { id: "play", title: "Play", subtitle: "Games and emulators", icon: "Games",
    test: (r) => ["Games", "Emulators"].includes(browseCategory(r)) },
  { id: "create", title: "Create", subtitle: "Photo, video and music", icon: "Multimedia",
    test: (r) => ["Photo & Video", "Entertainment"].includes(browseCategory(r)) },
  { id: "connect", title: "Connect", subtitle: "Chat, social and messaging", icon: "Social",
    test: (r) => browseCategory(r) === "Social" },
  { id: "tools", title: "Tools", subtitle: "Utilities and developer tools", icon: "Utilities",
    test: (r) => ["Utilities", "Developer"].includes(browseCategory(r)) },
  // F624a (concept K21): every app with a tvOS build, listed by Browse's page in the sideload build only.
  { id: "tvos", title: "tvOS", subtitle: "Apps for Apple TV", icon: "Multimedia",
    test: (r) => Boolean(r.tv) },
];
export const collection = (id) => COLLECTIONS.find((c) => c.id === id) ?? null;
export const collectionsFor = (jailbroken = true) => COLLECTIONS.filter((c) => Boolean(c.jailbreak) === Boolean(jailbroken));

// F490: the Collections that are not a Browse category already (the others repeat Themes, Games...): Browse's page lists
// them inside its one Categories group, only on the jailbroken build. `after`: the category each follows.
export const SUB_COLLECTIONS = [
  { id: "lock-screen", after: "Tweaks" }, { id: "home-screen", after: "Tweaks" }, { id: "keyboard", after: "Tweaks" },
  { id: "make-it-yours", after: "Themes" },
];
export const subCollectionsFor = (jailbroken = true) => (jailbroken ? SUB_COLLECTIONS.map((s) => ({ ...collection(s.id), after: s.after })) : []);

// F490: the line under each category's name on Browse's page.
export const CATEGORY_SUBTITLES = {
  Tweaks: "Change how iOS looks and works", Themes: "Icons, looks and SpringBoard themes",
  Games: "Play on your phone", Emulators: "Run games from older consoles", Entertainment: "Video, music and books",
  "Photo & Video": "Camera, editing and video", Social: "Chat, social and messaging", Lifestyle: "Daily life and fun",
  Utilities: "Tools for everyday jobs", Developer: "Terminals and developer tools", Other: "Apps that fit nowhere else",
  "(No Section)": "Apps whose source gives no category",
};

// Tweak Roulette's wheels: type (what kind of package, with its section icon), vibe (for fun: no data says what's
// "silly"), price (Spin always rests on Free; turned by hand, Paid picks a paid one). The apps builds spin app categories.
export const ROULETTE_VIBES = ["Useful", "Pretty", "Silly", "Tiny", "Clever", "Hidden Gem"];
export const ROULETTE_PRICES = ["Free", "Paid", "Free", "Free", "Paid", "Free"];
const ROULETTE_PER = 150;

// Rows -> the wheels' pool: [{ label, icon, rows, paid }] per type, rows the free ones and paid the paid ones, at most
// `per` each (spread evenly over the type's rows, by name, so the pool is the same between spins). F580: one type per
// Browse section (browseSection, the same names, icons and order as Browse's list) that has a free package or app, so a
// spin always lands on something. `icon`: the section's icon name (core/sectionicons.js), null for none (unknown icon).
// `genres`: as mergeSections.
export function roulettePool(rows, { jailbroken = true, per = ROULETTE_PER, genres = null } = {}) {
  const spread = (all) => {
    const step = all.length > per ? all.length / per : 1;
    return step === 1 ? all : Array.from({ length: per }, (_, i) => all[Math.floor(i * step)]);
  };
  const known = knownSections(rows);
  const by = new Map();
  for (const r of rows) {
    const name = browseSection(r, genres, known);
    if (name === NO_SECTION) continue; // B730: no category, no type
    if (!jailbroken && JAILBREAK_CATEGORIES.has(name)) continue;
    if (!by.has(name)) by.set(name, []);
    by.get(name).push(r);
  }
  return [...by.keys()]
    .filter((name) => by.get(name).some((r) => !r.paid))
    .sort((a, b) => sectionRank(a) - sectionRank(b) || (sectionRank(a) === 0 ? SECTION_ICONS.indexOf(a) - SECTION_ICONS.indexOf(b) : a.localeCompare(b)))
    .map((name) => {
      const all = by.get(name);
      return { label: name, icon: sectionIconName(name), rows: spread(all.filter((r) => !r.paid)), paid: spread(all.filter((r) => r.paid)) };
    });
}

// The wheels turned by hand: a package of type `label`, paid or free as the price wheel says, by `rand`; not `last`
// (the id shown before) when there's another. null when the sources have none of that kind.
export function choosePick(pool, label, { paid = false, last = null, rand = Math.random } = {}) {
  const t = (pool ?? []).find((x) => x.label === label);
  const rows = (paid ? t?.paid : t?.rows) ?? [];
  const fresh = rows.length > 1 ? rows.filter((r) => r.id !== last) : rows;
  return fresh.length ? fresh[Math.min(fresh.length - 1, Math.floor(rand() * fresh.length))] : null;
}

// One spin: a type that has packages, then one of its packages, both by `rand` (0 <= x < 1). -> { type, row }
// (type: the index on the type wheel) or null when no type has any.
export function spinPick(pool, rand = Math.random) {
  const full = (pool ?? []).map((t, i) => [t, i]).filter(([t]) => t.rows?.length);
  if (!full.length) return null;
  const [t, type] = full[Math.min(full.length - 1, Math.floor(rand() * full.length))];
  return { type, row: t.rows[Math.min(t.rows.length - 1, Math.floor(rand() * t.rows.length))] };
}

// Search (F101, docs/sileo-zebra.md 'Search'). Any non-blank query searches, one Latin character too (the user
// dropped Zebra's short-query rule); Canister still needs two (core/canister.js askable()).
export function searchable(query) {
  return String(query ?? "").trim() !== "";
}

// Does `s` hold `q` at the start of a word (after a character that is not a letter or digit)? "board" starts a
// word in "snow board" and "com.x.board", not in "keyboard". The start of `s` itself is the prefix tier's.
export function wordStart(s, q) {
  for (let i = s.indexOf(q, 1); i > 0; i = s.indexOf(q, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(s[i - 1])) return true;
  }
  return false;
}

// ---- Version History (F29) ---------------------------------------------------------------------------------

// APT: `offers` [{ key, stanza }] (every version every source lists) -> one entry per version, newest first:
// { version, keys: [source keys carrying it], size, debUrl, filename, sha256, md5sum, candidate, installed }. F133:
// sha256 / md5sum are the hashes of the stanza that gave debUrl (null when it lists none). `candidate` is the
// version the page shows; `installed` dpkg's. An installed version no source still offers is listed too (keys []),
// so Downgrade (N4) sees where the phone stands.
export function aptVersionList(offers, { candidate = null, installed = null } = {}) {
  const byVersion = new Map();
  for (const { key, stanza } of offers) {
    const v = String(stanza?.version ?? "");
    if (!v) continue;
    let o = byVersion.get(v);
    if (!o) {
      o = { version: v, keys: [], size: Number(stanza.size) > 0 ? Number(stanza.size) : null, debUrl: stanza.debUrl ?? null,
        filename: stanza.filename ?? null, ...stanzaHashes(stanza), candidate: v === candidate, installed: v === installed };
      byVersion.set(v, o);
    }
    if (!o.keys.includes(key)) o.keys.push(key);
    if (!o.debUrl && stanza.debUrl) Object.assign(o, { debUrl: stanza.debUrl, ...stanzaHashes(stanza) });
  }
  if (installed && !byVersion.has(installed)) {
    byVersion.set(installed, { version: installed, keys: [], size: null, debUrl: null, filename: null, sha256: null, md5sum: null,
      candidate: installed === candidate, installed: true });
  }
  return [...byVersion.values()].sort((a, b) => compareVersions(b.version, a.version));
}

// F133: a Packages stanza's SHA256 and MD5sum (lowercase hex, else null), for the shell to check a download apt
// doesn't make (F131's full-URL Filenames).
function stanzaHashes(stanza) {
  const hex = (v, n) => {
    const t = String(v ?? "").trim().toLowerCase();
    return t.length === n && /^[0-9a-f]+$/.test(t) ? t : null;
  };
  return { sha256: hex(stanza?.sha256, 64), md5sum: hex(stanza?.md5sum, 32) };
}

// AltStore: every versions[] entry of a parsed app (core/altstore.js parseApp), in the source's order (newest
// first), each with `runs` (this iOS is inside its min/maxOSVersion; ios null: true), `candidate` (the newest
// that runs: the one the page shows) and `installable` (it has an IPA or a signed link to install from).
export function altVersionList(app, ios = null) {
  const list = Array.isArray(app?.versions) ? app.versions : [];
  let candidate = false;
  return list.map((v) => {
    const runs = runsOn(v, ios);
    const isCandidate = runs && !candidate && !v.fromGithub; // F650: never a build the source left out
    if (isCandidate) candidate = true;
    const o = installOptions(v, null);
    return { ...v, runs, candidate: isCandidate, installable: Boolean(o.itms || o.download) };
  });
}

const sameRelease = (a, b) => Boolean(a && b) && a.tag === b.tag
  && `${a.user}/${a.repo}`.toLowerCase() === `${b.user}/${b.repo}`.toLowerCase();

// F650: the builds a source left out (core/ghbuilds.js readGhBuilds) put into a parsed source app (core/altparse.js),
// each right after the source's build of its release, so what the source lists first stays first. `listed`: the app
// stanza's versions (the ones this iOS runs), which gets an iPhone build only beside one it already has. An iPhone
// build is added only where the source has an iPhone build of that release (never to make a tvOS app an iPhone one).
// -> { versions, listed }, new arrays.
export function withGhBuilds(versions, listed, builds, ios = null) {
  const all = [...versions], shownHere = [...listed];
  const after = (list, anchor, v) => {
    let i = list.indexOf(anchor) + 1;
    while (list[i]?.fromGithub) i++;
    list.splice(i, 0, v);
  };
  const tvOnly = listed.every((x) => x.platform === "tvos");
  for (const b of builds) {
    if (all.some((v) => v.downloadURL === b.url)) continue;
    const release = githubDownload(b.anchor);
    const own = versions.filter((v) => !v.fromGithub && sameRelease(githubDownload(v.downloadURL), release));
    const tv = b.platform === "tvos";
    const anchor = own.find((v) => v.platform !== "tvos") ?? (tv ? own[0] : undefined);
    if (!anchor) continue;
    const v = { version: anchor.version, buildVersion: anchor.buildVersion ?? null, date: anchor.date ?? null,
      localizedDescription: anchor.localizedDescription ?? "", downloadURL: b.url, size: b.size,
      minOSVersion: b.minOSVersion ?? null, maxOSVersion: null, manifestURL: null, platformSaid: true,
      ...(tv ? { platform: "tvos" } : {}), ...(anchor.livecontainer ? { livecontainer: true } : {}), fromGithub: true };
    after(all, anchor, v);
    if (shownHere.includes(anchor) && (tv ? tvOnly : runsOn(v, ios))) after(shownHere, anchor, v);
  }
  return { versions: all, listed: shownHere };
}

export function createCatalog() {
  const sources = new Map(); // key -> { byId: Map(id -> { row, stanza }) }
  let merged = null;         // "All Sources": id -> { row, stanza, key }, built when first asked, dropped on load
  const sorted = new Map();  // key -> rows sorted by name (cache)
  let hidden = new Set();    // Section Visibility (Cydia's CydiaSections Hidden): section names left out of lists
  const shown = new Map();   // key -> sorted rows outside hidden sections (cache)
  let hiddenAuthors = new Set(); // F104: lower-cased author/maintainer names whose packages are left out of lists
  let blocked = new IdSet(); // F226: package ids blocked on the device, left out like hidden sections' packages
  let device = null;         // F17: the device rows are judged for (core/compat.js), or null before one is set
  let fitFilter = false;     // and whether rows that can't work on it are left out
  const fitting = new Map(); // key -> sorted rows that can work on the device (cache)
  let appsOnly = false;       // F37: the device isn't jailbroken: only AltStore sources (`alt:` keys) count
  // F302: Tweak Sources in the sideload build: APT sources loaded with { tweaks: true } (injectable tweaks only) count
  // on their own (their source page, a tweak's page) but stay out of All Sources, Search and Browse.
  const tweakKeys = new Set();
  const counts = (key) => !appsOnly || isAltKey(key) || tweakKeys.has(key);
  const inAll = (key) => !appsOnly || isAltKey(key);
  // B407: a map over several sources' packages. apt takes Oreo and oreo as one package, so ids compare ignoring case;
  // without a jailbreak the ids are apps' bundle IDs, kept apart as spelled.
  const mergeMap = () => (appsOnly ? new Map() : new IdMap());
  const ipaInfo = new Map(); // F160: downloadURL -> what the IPA itself says (core/ipainfo.js), from the UI
  const judged = (st) => (st?.kind === "ipa" && st.downloadURL && ipaInfo.has(st.downloadURL) ? withIpaInfo(st, ipaInfo.get(st.downloadURL)) : st);
  // F382: Source Filters. `filterStore` is the stored choices (null until the UI sent them: nothing filtered), each
  // source's resolved switches cached by key; `filterGen` tells the list caches built on them that they changed.
  let filterStore = null, filterLite = false, filterGen = 0;
  const keyFilters = new Map();
  function filtersOf(key) {
    if (!filterStore) return null;
    let f = keyFilters.get(key);
    if (!f) { f = resolveFilters(filterStore, [key], { lite: filterLite }).byKey[key]; keyFilters.set(key, f); }
    return f;
  }
  const filteredOut = (r) => {
    const f = filtersOf(r.key);
    return Boolean(f) && ((f.old && r._old) || (f.unknown && r._unk) || (f.paid && r.paid) || (f.appTweaks && tweakKeys.has(r.key) && !r._app));
  };
  // Works on My Phone: a source's own switch, else All Sources' (setDevice's filter).
  const misfit = (r) => {
    if (!device || !isIncompatible(r.compat)) return false;
    const own = filtersOf(r.key)?.fit;
    return typeof own === "boolean" ? own : fitFilter;
  };
  function setFilters(stored, { lite = false } = {}) {
    filterStore = stored == null ? null : normalizeFilters(stored);
    filterLite = Boolean(lite);
    keyFilters.clear();
    filterGen++;
    sorted.clear();
    shown.clear();
    fitting.clear();
    syncJailbreak(); // F667: a source's own Works on My Phone
    return filterStore ? Object.keys(filterStore).length : 0;
  }
  // B377: the Tweak Index's (or this device's) verdicts: "id@version" -> true when that tweak can't go into an app
  // (systemOnly, or refused: core/tweakindex.js dropsFromCatalog), false when it can. B391: a Tweak Source's row is
  // listed (App Tweaks, Search, Sections' counts, its source's list) by its verdict; with none, only when its name or
  // description mentions a known app or one of the user's, or this phone found it to work. One an app already has is
  // always listed. Nothing is downloaded to find out. package() still opens what isn't listed.
  const tweakVerdicts = new Map();
  let tweakKnown = { apps: {}, held: new Set(), worked: new Set() };
  let mentions = hintMatcher();
  function systemTweak(r) {
    if (!tweakKeys.has(r.key)) return false;
    const not = notForApps(r);
    return not && !showsJailbreak(r.key); // F667: Show Incompatible lists them, marked (syncJailbreak)
  }
  function notForApps(r) {
    const drop = tweakVerdicts.get(`${r.id}@${r.version}`);
    if (drop !== undefined) {
      r._guess = undefined;
      return drop && !tweakKnown.held.has(r.id);
    }
    r._guess ??= mentions({ name: r.name, description: sources.get(r.key)?.byId.get(r.id)?.stanza.description });
    return !r._guess.length && !tweakKnown.worked.has(r.id) && !tweakKnown.held.has(r.id);
  }
  function tweaksChanged() {
    filterGen++;
    sorted.clear();
    shown.clear();
    fitting.clear();
    syncJailbreak(); // F667: a new verdict or known app changes which are jailbreak-only
  }
  // F667: Show Incompatible (Works on My Phone off; a source's own switch wins, as in misfit()) in the sideload build
  // also lists a Tweak Source's jailbreak-only tweaks: those load() left out and those systemTweak() hides. Each is
  // marked `jailbreakOnly`, never `injectable`. The ones left out are parsed from the kept text only while the switch is
  // on: off keeps just the text, and gives the lists as they were.
  const showsJailbreak = (key) => appsOnly && tweakKeys.has(key) && !(filtersOf(key)?.fit ?? fitFilter);
  function markJailbreak(e, on) {
    if (on === Boolean(e.row.jailbreakOnly)) return false;
    if (on) {
      e.plain = e.stanza;
      e.stanza = { ...e.stanza, injectable: false, jailbreakOnly: true };
      e.row.jailbreakOnly = true;
    } else {
      e.stanza = e.plain;
      delete e.row.jailbreakOnly;
    }
    judge(e);
    return true;
  }
  function syncJailbreak() {
    let changed = false;
    for (const key of tweakKeys) {
      const src = sources.get(key);
      const on = showsJailbreak(key);
      if (!src || (!on && !src.jailbreak)) continue;
      if (on && !src.jailbreak) {
        const { text, root } = src.raw;
        const extra = new IdMap();
        for (const st of parseControl(text)) {
          if (!st.package || src.byId.has(st.package) || !isVisible(st) || !forIPhone(st)) continue;
          addStanza(extra, st, key, root);
        }
        for (const [id, e] of extra) { judge(e); src.byId.set(id, e); }
        src.jailbreak = new Set(extra.keys()); // the ids to take out again
        changed = true;
      } else if (!on) {
        for (const id of src.jailbreak) src.byId.delete(id);
      }
      for (const e of src.byId.values()) {
        if (markJailbreak(e, on && (src.jailbreak.has(e.row.id) || notForApps(e.row)))) changed = true;
      }
      if (!on) { src.jailbreak = null; changed = true; }
    }
    if (!changed) return;
    merged = null;
    filterGen++;
    sorted.clear();
    shown.clear();
    fitting.clear();
  }
  // A jailbreak tweak for an iPhone, or for any: not a Mac's or an Apple TV's build.
  const forIPhone = (st) => /^(iphoneos-|all$)/.test(String(st.architecture ?? "").trim());
  // A jailbreak-only copy never stands in for one that isn't, whatever their versions.
  const better = (cur, e) => Boolean(cur.row.jailbreakOnly) !== Boolean(e.row.jailbreakOnly)
    ? Boolean(cur.row.jailbreakOnly) : compareVersions(cur.stanza.version, e.stanza.version) < 0;
  function setTweakVerdicts(map) {
    let changed = false;
    for (const [k, drop] of Object.entries(map && typeof map === "object" ? map : {})) {
      if (typeof drop === "boolean") {
        if (tweakVerdicts.get(k) !== drop) { tweakVerdicts.set(k, drop); changed = true; }
      } else if (drop === null && tweakVerdicts.delete(k)) changed = true;
    }
    if (changed) tweaksChanged();
    let dropped = 0;
    for (const drop of tweakVerdicts.values()) if (drop) dropped++;
    return dropped;
  }
  function setTweakKnown({ apps = {}, held = [], worked = [] } = {}) {
    tweakKnown = { apps: apps ?? {}, held: new Set(held), worked: new Set(worked) };
    mentions = hintMatcher(tweakKnown.apps);
    for (const k of tweakKeys) for (const e of sources.get(k)?.byId.values() ?? []) e.row._guess = undefined;
    tweaksChanged();
  }
  // F382: the newest version of each id across the counted sources, unfiltered rows only (Newest Copy Only), and All
  // Sources' merge without filtered rows (an id whose newest copy is filtered out falls back to the next one).
  let listCacheOf = [null, -1], newestCopy = new Map(), listMerged = new Map();
  function listMerges() {
    const all = entries(ALL);
    if (listCacheOf[0] === all && listCacheOf[1] === filterGen) return;
    newestCopy = mergeMap();
    listMerged = mergeMap();
    const newestEntry = mergeMap();
    for (const [k, { byId }] of sources) {
      if (!counts(k)) continue;
      for (const e of byId.values()) {
        const id = e.row.id;
        if (filteredOut(e.row) || systemTweak(e.row) || !listed(e.row)) continue;
        const best = newestEntry.get(id);
        if (!best || better(best, e)) { newestEntry.set(id, e); newestCopy.set(id, e.stanza.version); }
        if (!inAll(k)) continue;
        const cur = listMerged.get(id);
        if (!cur || compareVersions(cur.stanza.version, e.stanza.version) < 0) listMerged.set(id, e);
      }
    }
    listCacheOf = [all, filterGen];
  }
  const dupesOn = () => Boolean(filterStore) && filterOn(filterStore, ALL_SOURCES, "dupes");
  const olderCopy = (e) => compareVersions(newestCopy.get(e.row.id) ?? e.stanza.version, e.stanza.version) > 0;

  // F302: an injectable tweak goes into a signed app, so a phone without a jailbreak takes it.
  const judge = (e) => {
    e.row.compat = device && !(e.stanza.injectable && device.jailbreak === "none") ? compatCode(judged(e.stanza), device) : null;
    // B524: the IPA's own platform (read on this device) wins over the source's platform field, as on the app page.
    const said = e.stanza.kind === "ipa" && e.stanza.downloadURL ? ipaInfo.get(e.stanza.downloadURL)?.platform : null;
    if (e.row._tv0 === undefined) e.row._tv0 = e.row.tvos;
    e.row.tvos = said ? (said === "tvos" ? true : undefined) : e.row._tv0;
    // F624a: `tv`, the version of the newest tvOS build among all the source lists (the stanza keeps only the
    // iPhone's when the app has both). It says nothing about the badge: that stays `tvos`, for tvOS-only apps.
    const builds = withKnownPlatforms(e.app?.versions ?? e.stanza.ipa?.versions, (url) => ipaInfo.get(url));
    const tv = builds.find((v) => v.platform === "tvos" && !v.fromGithub) ?? builds.find((v) => v.platform === "tvos");
    e.row.tv = tv?.version;
    e.row.tvGithub = tv?.fromGithub;
  };

  // One visible stanza into a source's packages (`tweaks`: a Tweak Source's).
  function addStanza(byId, st, key, root, tweaks = false) {
    const cur = byId.get(st.package);
    st.debUrl = root ? resolveFilename(root, st.filename) : null;
    // One source can list several versions of a package: the newest is the candidate, as in apt. The others
    // stay in `older` for the Version History page (F29, history()).
    const than = cur ? compareVersions(cur.stanza.version, st.version) : -1;
    // B429: the same version built for both architectures (Chariz: iphoneos-arm first): App Tweaks Only asks whether
    // any of its builds can go into an app. The first stays the candidate, the one the Tweak Index checked.
    if (tweaks && than === 0) cur.row._app ||= isAppTweak(st);
    if (than >= 0) { cur.older.push(st); return; }
    st.iconUrl = resolveIcon(root, st.icon);
    byId.set(st.package, { stanza: st, row: makeRow(st, key), older: cur ? [cur.stanza, ...cur.older] : [] });
  }

  // F302: `opts.tweaks`: a Tweak Source of the sideload build: only what core/tweaks.js injectableFromFields keeps,
  // iphoneos-arm64 and iphoneos-arm alike, each stanza marked `injectable`. F667: the text is kept for the rest
  // (syncJailbreak).
  function load(key, text, root, arch = DEFAULT_ARCH, opts = {}) {
    const byId = new IdMap();
    const tweaks = Boolean(opts?.tweaks);
    if (tweaks) tweakKeys.add(key); else tweakKeys.delete(key);
    for (const st of parseControl(text)) {
      if (tweaks) {
        if (!st.package || !isVisible(st) || !injectableFromFields(st).ok) continue;
        st.injectable = true;
      } else if (!st.package || !matchesArch(st, arch) || !isVisible(st)) continue;
      addStanza(byId, st, key, root, tweaks);
    }
    for (const e of byId.values()) judge(e);
    const count = byId.size; // without the jailbreak-only ones syncJailbreak may add
    sources.set(key, { byId, ...(tweaks ? { raw: { text, root } } : {}) });
    merged = null;
    sorted.clear();
    shown.clear();
    fitting.clear();
    syncJailbreak();
    return count;
  }

  // F9: an AltStore source's JSON (text or parsed). Its apps go in like packages; the rest (news, header, tint,
  // featured apps) is kept for its source page. F16a: `format` (the source record's: altstore, esign, scarlet,
  // gbox; none is AltStore) picks the reader (core/altstore.js parseSource), so each app's `extra` comes along.
  const altMeta = new Map(); // key -> parsed source without apps
  // F178: `hide`, bundle IDs left out of this source (core/appoffer.js hiddenAltApps: the lite iFizBox IPA in the
  // jailbreak app); the source's count and page leave them out too.
  function loadAlt(key, json, ios = null, format = null, hide = []) {
    const parsed = parseSource(format, json);
    const skip = new Set(Array.isArray(hide) ? hide : []);
    if (skip.size) {
      parsed.apps = parsed.apps.filter((a) => !skip.has(a.bundleIdentifier));
      const kept = new Set(parsed.apps.map((a) => a.id));
      parsed.featuredApps = (parsed.featuredApps ?? []).filter((id) => kept.has(id));
    }
    const byId = new Map();
    for (const app of parsed.apps) {
      const st = appStanza(app, { url: key.replace(/^alt:/, ""), name: parsed.name }, ios);
      // `app` keeps every versions[] entry (the stanza only those that run here) for Version History (F29).
      // B269: an entry that can't be signed and installed (no IPA download, a .deb, an App Store link, a web clip)
      // is marked; while not jailbroken it stays out of every list, Search, Browse and the source's own list.
      if (st) byId.set(st.package, { stanza: st, row: { ...makeRow(st, key), unsignable: !signableApp(st).ok }, app, ios });
    }
    // F650: a GitHub app source has every IPA already (B810)
    if (format === "github") githubSources.add(key); else githubSources.delete(key);
    for (const [id, e] of byId) putGhBuilds(e, ghBuilds.get(key)?.get(id)); // kept over a reload
    for (const e of byId.values()) judge(e);
    const { apps, ...meta } = parsed;
    altMeta.set(key, meta);
    sources.set(key, { byId });
    merged = null;
    sorted.clear();
    shown.clear();
    fitting.clear();
    return byId.size;
  }

  // F650: the IPAs a source leaves out of its GitHub releases (core/ghbuilds.js). ghApps() says what to ask about,
  // addGhBuilds() puts the answers in.
  const ghBuilds = new Map(); // source key -> Map(id -> Map(url -> build))
  const githubSources = new Set();
  function putGhBuilds(e, builds) {
    if (!builds?.size || !e.app) return;
    const { versions, listed } = withGhBuilds(e.app.versions, e.stanza.ipa.versions, [...builds.values()], e.ios);
    e.app = { ...e.app, versions };
    e.stanza.ipa = { ...e.stanza.ipa, versions: listed };
  }
  function ghApps() {
    const out = [];
    for (const [key, { byId }] of sources) {
      if (githubSources.has(key)) continue;
      for (const [id, e] of byId) {
        if (!e.app || e.row.unsignable) continue;
        const urls = e.app.versions.filter((v) => !v.fromGithub && githubDownload(v.downloadURL)).map((v) => v.downloadURL);
        const newest = e.app.versions.filter((v) => !v.fromGithub).reduce((top, v) => (compareOS(v.version, top) > 0 ? v.version : top), "");
        if (urls.length) out.push({ key, id, bundleId: e.app.bundleIdentifier, urls, newest });
      }
    }
    return out;
  }
  // -> how many apps got a build
  function addGhBuilds(list) {
    const touched = new Set();
    for (const b of Array.isArray(list) ? list : []) {
      let ids = ghBuilds.get(b.key);
      if (!ids) ghBuilds.set(b.key, ids = new Map());
      if (!ids.has(b.id)) ids.set(b.id, new Map());
      ids.get(b.id).set(b.url, b);
      const e = sources.get(b.key)?.byId.get(b.id);
      if (e) touched.add(e);
    }
    let n = 0;
    for (const e of touched) {
      const had = e.app?.versions.length;
      putGhBuilds(e, ghBuilds.get(e.row.key)?.get(e.row.id));
      if (e.app?.versions.length !== had) { judge(e); n++; }
    }
    if (n) { shown.clear(); fitting.clear(); }
    return n;
  }

  function altSource(key) {
    const meta = altMeta.get(key);
    if (!meta) return null;
    const byId = sources.get(key)?.byId ?? new Map();
    const featured = meta.featuredApps.map((id) => byId.get(id)?.row).filter(Boolean).map(slim);
    return { ...meta, featured, count: [...byId.values()].filter((e) => listed(e.row)).length };
  }

  function remove(key) {
    tweakKeys.delete(key); // F302
    altMeta.delete(key);
    ghBuilds.delete(key); // F650
    githubSources.delete(key);
    sources.delete(key);
    merged = null;
    sorted.clear();
    shown.clear();
    fitting.clear();
  }

  // F17: judge every row for `device` ({ ios, jailbreak }; null clears it). Returns how many rows can't work on it.
  function setDevice(next, { filter = true } = {}) {
    device = next ? normalizeDevice(next) : null;
    fitFilter = Boolean(device && filter);
    const apps = device?.jailbreak === "none";
    if (apps !== appsOnly) { appsOnly = apps; merged = null; sorted.clear(); }
    syncJailbreak(); // F667
    let no = 0;
    for (const { byId } of sources.values()) for (const e of byId.values()) { judge(e); if (isIncompatible(e.row.compat)) no++; }
    shown.clear();
    fitting.clear();
    return no;
  }

  // F160: what IPAs said about themselves; only the apps whose candidate is one of them are judged again.
  function setIpaInfo(map) {
    const urls = new Set();
    for (const [url, info] of Object.entries(map && typeof map === "object" ? map : {})) {
      if (info && typeof info === "object") { ipaInfo.set(url, info); urls.add(url); }
    }
    if (!urls.size) return ipaInfo.size;
    // F628: any of the app's builds, not only the one listed: `tv` is worked out from all of them
    const said = (e) => urls.has(e.stanza.downloadURL) || Boolean(e.app?.versions.some((v) => urls.has(v.downloadURL)));
    for (const { byId } of sources.values()) for (const e of byId.values()) if (said(e)) judge(e);
    shown.clear();
    fitting.clear();
    return ipaInfo.size;
  }

  // F628: the IPAs whose name hints at tvOS in a source that doesn't say (core/ipainfo.js tvHintUrls).
  function tvHints() {
    const urls = new Set();
    for (const { byId } of sources.values()) {
      for (const e of byId.values()) if (e.app && !e.row.unsignable) for (const u of tvHintUrls(e.app, e.stanza.downloadURL)) urls.add(u);
    }
    return [...urls];
  }

  function setHidden(names) {
    hidden = new Set((Array.isArray(names) ? names : []).filter((n) => typeof n === "string"));
    shown.clear();
    return hidden.size;
  }

  // F104: Hide by Author. Names compare lower-cased, as author() does.
  function setHiddenAuthors(names) {
    hiddenAuthors = new Set((Array.isArray(names) ? names : []).filter((n) => typeof n === "string" && n.trim())
      .map((n) => n.trim().toLowerCase()));
    shown.clear();
    return hiddenAuthors.size;
  }
  const byHiddenAuthor = (r) => hiddenAuthors.size > 0 && (hiddenAuthors.has(r._a) || hiddenAuthors.has(r._m));
  // F226: Block. These ids drop out of every list, Search, Sections' counts, the author page and Changes;
  // package() still opens one, so its page can unblock it, and upgrades() still sees it (Changes files it as ignored).
  function setBlocked(ids) {
    blocked = new IdSet((Array.isArray(ids) ? ids : []).filter((n) => typeof n === "string" && n));
    shown.clear();
    return blocked.size;
  }
  const isBlocked = (r) => blocked.size > 0 && blocked.has(r.id);
  const isHidden = (r) => hidden.has(r.section) || byHiddenAuthor(r) || isBlocked(r);
  // B269: rows a list may show at all: while not jailbroken (the sideload build), no app entry that can't be signed.
  const listed = (r) => !(appsOnly && r.unsignable);

  // id -> entry for a source, or the merge of all of them: the newest version wins; on a tie, the first source
  // loaded keeps it (apt's default: equal pins, first listed).
  function entries(key) {
    if (key !== ALL) return (counts(key) && sources.get(key)?.byId) || new Map();
    if (merged) return merged;
    merged = mergeMap();
    for (const [k, { byId }] of sources) {
      if (!inAll(k)) continue;
      for (const e of byId.values()) {
        const id = e.row.id;
        const cur = merged.get(id);
        if (!cur || compareVersions(cur.stanza.version, e.stanza.version) < 0) merged.set(id, e);
      }
    }
    return merged;
  }

  // B341: the Tweak Sources' injectable tweaks merged like All Sources (newest version wins), for the sideload
  // build's App Tweaks section; empty elsewhere. Rebuilt with the All Sources merge (the sourceCounts trick).
  let tweakMerged = new Map(), tweakOf = null, tweakSorted = [], tweakGen = -1;
  function tweakEntries() {
    if (!appsOnly || !tweakKeys.size) return new Map();
    const all = entries(ALL);
    if (tweakOf === all && tweakGen === filterGen) return tweakMerged;
    tweakMerged = new IdMap();
    const kept = new IdMap(); // F382: the same merge over the rows the Source Filters keep, for the section's list
    for (const k of tweakKeys) {
      for (const [id, e] of sources.get(k)?.byId ?? []) {
        const cur = tweakMerged.get(id);
        if (!cur || better(cur, e)) tweakMerged.set(id, e);
        if (filteredOut(e.row) || systemTweak(e.row)) continue;
        const was = kept.get(id);
        if (!was || better(was, e)) kept.set(id, e);
      }
    }
    tweakSorted = [...kept.values()].map((e) => e.row).sort(compareNames);
    tweakOf = all;
    tweakGen = filterGen;
    return tweakMerged;
  }
  // What App Tweaks lists: those rows outside hidden sections, blocked ids and hidden authors (and misfits).
  function tweakRows() {
    if (!tweakEntries().size) return [];
    return tweakSorted.filter((r) => !misfit(r) && !isHidden(r));
  }
  // An entry of `key`, or (All Sources, sideload build) of the App Tweaks merge: a tweak opened from that section.
  const entryOf = (id, key) => entries(key).get(id) ?? (key === ALL ? tweakEntries().get(id) : undefined);

  function rowsOf(key) {
    let rows = sorted.get(key);
    if (!rows) {
      // F382: the Source Filters' rows left out; All Sources from the merge of what they keep, and a source's own
      // list without what another source has newer (Newest Copy Only).
      const from = filterStore ? (listMerges(), key === ALL ? listMerged : entries(key)) : entries(key);
      const dupes = key !== ALL && dupesOn();
      rows = [...from.values()].filter((e) => listed(e.row) && !filteredOut(e.row) && !systemTweak(e.row) && !(dupes && olderCopy(e)))
        .map((e) => e.row).sort(compareNames);
      sorted.set(key, rows);
    }
    return rows;
  }

  // rowsOf without what can't work on the device (F17), when that filter is on.
  function fitOf(key) {
    if (!device) return rowsOf(key);
    let rows = fitting.get(key);
    if (!rows) {
      rows = rowsOf(key).filter((r) => !misfit(r));
      fitting.set(key, rows);
    }
    return rows;
  }

  // fitOf without the hidden sections: what every list, Search and Changes draw from.
  function visibleOf(key) {
    if (!hidden.size && !hiddenAuthors.size && !blocked.size) return fitOf(key);
    let rows = shown.get(key);
    if (!rows) {
      rows = fitOf(key).filter((r) => !isHidden(r));
      shown.set(key, rows);
    }
    return rows;
  }

  // `total` counts visible packages only. With { hidden: true } (Section Visibility's edit mode) hidden sections
  // are listed too, each marked; without it they are left out.
  function sections(key = ALL, { hidden: withHidden = false } = {}) {
    const counts = new Map();
    for (const r of fitOf(key)) if (!byHiddenAuthor(r) && !isBlocked(r)) counts.set(r.section, (counts.get(r.section) ?? 0) + 1);
    const list = [...counts].filter(([name]) => withHidden || !hidden.has(name))
      .map(([name, count]) => (withHidden ? { name, count, hidden: hidden.has(name) } : { name, count }))
      .sort((a, b) => collator.compare(a.name, b.name));
    // B341: the sideload build's App Tweaks, under All Sources (each Tweak Source keeps its own sections).
    const tweaks = key === ALL ? tweakRows().length : 0;
    if (tweaks && (withHidden || !hidden.has(APP_TWEAKS))) {
      list.push(withHidden ? { name: APP_TWEAKS, count: tweaks, hidden: hidden.has(APP_TWEAKS) } : { name: APP_TWEAKS, count: tweaks });
      list.sort((a, b) => collator.compare(a.name, b.name));
    }
    const older = olderHidden(key);
    return { total: visibleOf(key).length, sections: list, ...(older ? { older } : {}) };
  }

  // B676: how many of a source's apps Newest Copy Only leaves out of its list because another source has them newer
  // (those that would otherwise show), so the Sources badge and the source's page can say why the file's count is more.
  function olderHidden(key) {
    if (key === ALL || !filterStore || !dupesOn()) return 0;
    listMerges();
    let n = 0;
    for (const e of entries(key).values()) {
      if (listed(e.row) && !filteredOut(e.row) && !systemTweak(e.row) && olderCopy(e) && !misfit(e.row) && !isHidden(e.row)) n++;
    }
    return n;
  }

  function list(key = ALL, section = ALL) {
    if (key === ALL && section === APP_TWEAKS && appsOnly) return hidden.has(APP_TWEAKS) ? [] : tweakRows().map(slim);
    const rows = visibleOf(key);
    return (section === ALL ? rows : rows.filter((r) => r.section === section)).map(slim);
  }

  // F101: id -> how many (counted) sources list it, rankPopular's measure; rebuilt when the merge is.
  let spread = null, spreadOf = null;
  function sourceCounts() {
    const all = entries(ALL);
    if (spreadOf === all) return spread;
    spread = mergeMap();
    for (const [k, { byId }] of sources) {
      if (!counts(k)) continue;
      for (const { row } of byId.values()) spread.set(row.id, (spread.get(row.id) ?? 0) + 1);
    }
    spreadOf = all;
    return spread;
  }

  // B364: the sideload build's unfiltered Search pool: All Sources' apps and the App Tweaks merge, by name (an id in
  // both keeps the app's row). Cached on the two lists it is made of.
  let poolOf = [null, null], pool = [];
  function appsAndTweaks() {
    tweakEntries();
    const apps = rowsOf(ALL);
    if (poolOf[0] === apps && poolOf[1] === tweakSorted) return pool;
    const ids = new Set(apps.map((r) => r.id));
    pool = tweakSorted.length ? [...apps, ...tweakSorted.filter((r) => !ids.has(r.id))].sort(compareNames) : apps;
    poolOf = [apps, tweakSorted];
    return pool;
  }

  // F624b: the Platform filter's apps, id -> the row with the tvOS build: in `source`'s own list, else as the tvOS
  // category lists them. `shown(r)` is a passing row `r` as it should read: the tvOS build's own copy (`ownSource`, it
  // opens in that source) where the row is another source's.
  function tvCopies(source) {
    const rows = source
      ? [...entries(source).values()].map((e) => e.row)
        .filter((r) => r.tv && listed(r) && !filteredOut(r) && !systemTweak(r) && !misfit(r) && !isHidden(r)).map(slim)
      : tvosApps();
    const by = new Map(rows.map((r) => [r.id, r]));
    const shown = (r) => {
      const copy = by.get(r.id);
      return (source ? r.key === source : !copy.ownSource) ? r : { ...r, ...copy, tvos: copy.tvos, ownSource: true };
    };
    return { has: (r) => by.has(r.id), shown };
  }

  // Search's filters as one row test, shared by search() and refine() (F426b): `section`, `installed` and `price` as
  // search() documents them. Null when they leave nothing (App Tweaks while that section is hidden).
  // B341: in the sideload build, App Tweaks (or All Tweaks) over All Sources is the Tweak Sources' app tweaks.
  const isAppTweaks = (section, key) => appsOnly && key === ALL && (section === APP_TWEAKS || section === "group:Tweaks");
  function filterTest({ section = null, installed = null, price = null, updated = null } = {}, key = ALL) {
    const since = updated ? Date.now() - Number(updated) * 864e5 : null; // days; a package without a date fails it
    const appTweaks = isAppTweaks(section, key);
    if (appTweaks && hidden.has(APP_TWEAKS)) return null;
    const inSection = appTweaks ? (r) => tweakKeys.has(r.key) : sectionTest(section);
    return (r) => {
      if (inSection && !inSection(r)) return false;
      if (installed === "installed" && !statusById.has(r.id)) return false;
      if (installed === "not" && statusById.has(r.id)) return false;
      if (price === "paid" && !r.paid) return false;
      if (price === "free" && r.paid) return false;
      if (since != null && !(new Date(dateOf(r.id) ?? NaN).getTime() >= since)) return false;
      return true;
    };
  }

  // Every word must appear somewhere (name, id, description, author or maintainer). Ranked: exact name or id,
  // then name or id starting with the query, then the query starting a word in the name or id (F101), then the
  // query inside the name or id, then author or maintainer, then the rest. Within a tier (Sileo): the name
  // closest in length to the query, then the most sources listing it, then by name. Any non-blank query
  // searches (searchable()).
  // Search's filters (F35, all optional): `section` a section name or a SECTION_GROUPS group ("group:Tweaks"),
  // `source` a source key, `installed` "installed" | "not", `price` "free" | "paid", `platform` "tvos" (F624b: apps with
  // a tvOS build). With the Works on My Phone filter on, what can't work drops out, except an exact name or id match:
  // that one stays, marked `exact`, with `why` ("Needs iOS 15 or earlier") for the row's subtitle.
  function search(query, { limit = 2000, section = null, source = null, installed = null, price = null, updated = null, platform = null } = {}) {
    const q = String(query ?? "").trim().toLowerCase();
    if (!searchable(q)) return [];
    const words = q.split(/\s+/);
    const key = source && sources.has(source) ? source : ALL;
    if (source && key === ALL) return []; // a source that isn't loaded has nothing
    // B341: in the sideload build, App Tweaks (or All Tweaks) searches the Tweak Sources' app tweaks instead.
    const appTweaks = isAppTweaks(section, key);
    const passes = filterTest({ section, installed, price, updated }, key);
    if (!passes) return [];
    // B364: and an unfiltered one (no section) takes them in beside the apps, or a tweak whose source was added
    // dropped out of Search altogether (Other Sources leaves out what added sources list).
    const withTweaks = appsOnly && key === ALL && !sectionTest(section) && !hidden.has(APP_TWEAKS);
    const hits = [];
    const listed = sourceCounts();
    const tv = platform === "tvos" ? tvCopies(source) : null;
    for (const r of appTweaks ? (tweakEntries(), tweakSorted) : withTweaks ? appsAndTweaks() : rowsOf(key)) {
      if (isHidden(r)) continue;
      if (!words.every((w) => r._hay.includes(w))) continue;
      if (!passes(r) || (tv && !tv.has(r))) continue;
      let rank = 5;
      if (r._n === q || r._id === q) rank = 0;
      else if (r._n.startsWith(q) || r._id.startsWith(q)) rank = 1;
      else if (r._n.includes(q) || r._id.includes(q)) rank = wordStart(r._n, q) || wordStart(r._id, q) ? 2 : 3;
      else if (r._a.includes(q) || r._m.includes(q)) rank = 4;
      if (rank !== 0 && misfit(r)) continue;
      // One number sorts by tier, then length gap, then sources (most first); rows come in name order (rowsOf)
      // and the sort is stable, so name breaks the last tie without the collator. Twice R12's ~4 ms otherwise.
      const gap = Math.min(Math.abs(r._n.length - q.length), 9999);
      hits.push([rank * 1e8 + gap * 1e4 + (9999 - Math.min(listed.get(r.id) ?? 0, 9999)), rank, r]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    return hits.slice(0, limit).map(([, rank, r]) => {
      const out = tv ? tv.shown(slim(r)) : slim(r);
      if (rank === 0 && isIncompatible(r.compat)) {
        out.exact = true;
        out.why = needText(compat(judged(entryOf(r.id, key).stanza), device));
      }
      return out;
    });
  }

  // F104: a hidden author's own page still lists their packages (hidden sections and blocked ids stay out).
  // B363: names compare lower-cased with spaces left out ("Big Boss" is "BigBoss"). What can't work on the device stays in, marked
  // `misfit` with `why` for the row's subtitle (BigBoss's packages are mostly rootful: the page was empty on a
  // rootless phone). The sideload build looks in the Tweak Sources too (appsAndTweaks), not only All Sources' apps.
  function author(name) {
    const same = (s) => s.replace(/\s+/g, "");
    const n = same(String(name ?? "").trim().toLowerCase());
    if (!n) return [];
    const pool = appsOnly ? appsAndTweaks() : rowsOf(ALL);
    return pool.filter((r) => !hidden.has(r.section) && !isBlocked(r) && (same(r._a) === n || same(r._m) === n)).map((r) => {
      const out = slim(r);
      if (misfit(r)) {
        out.misfit = true;
        const e = entryOf(r.id, ALL);
        if (e) out.why = needText(compat(judged(e.stanza), device));
      }
      return out;
    });
  }

  // B482: one source's own row for an id, as its list would show it but kept when another source has it newer
  // (Newest Copy Only), or null. Changes asks for an installed app's own source's copy with it.
  function row(id, key) {
    if (key === ALL) return null;
    const r = entries(key).get(id)?.row;
    if (!r || !listed(r) || filteredOut(r) || systemTweak(r) || (device && misfit(r)) || isHidden(r)) return null;
    return slim(r);
  }

  function pkg(id, key = ALL) {
    const e = entryOf(id, key);
    if (!e) return installedOnly(id);
    const others = [];
    for (const [k, { byId }] of sources) {
      if (!counts(k)) continue;
      const o = byId.get(id);
      if (o) others.push({ key: k, version: o.stanza.version });
    }
    return { stanza: e.stanza, key: e.row.key, row: slim(e.row), others };
  }

  // B562: the package of an installed app in its own source: `id` is its bundle ID, `name` the record's. Where the
  // source lists different apps under that ID, the one of that name (null: it lists none by that name any more).
  function appPackage(id, name, key) {
    const mine = [...(sources.get(key)?.byId.values() ?? [])].filter((e) => e.app?.bundleIdentifier === id);
    if (!mine.some((e) => e.app.shared)) return pkg(id, key);
    const hit = mine.find((e) => sameEntry(e.app, { name, key }));
    return hit ? pkg(hit.row.id, key) : null;
  }

  // B391: what a source's featured banners may show (screens/extras.js): a hidden tweak's banner stays away too.
  function shows(id, key) {
    return tweakKeys.has(key) ? visibleOf(key).some((r) => sameId(r.id, id)) : Boolean(pkg(id, key));
  }

  // Version History (F29): every version of `id` on offer. APT: each version any source carries (the candidate
  // and the older ones a Packages file also lists), merged by version (aptVersionList); AltStore: every versions[]
  // entry of the app in the source of the page (altVersionList). Null when the package isn't in the catalog.
  function history(id, key = ALL) {
    const e = entryOf(id, key);
    if (!e) {
      const st = statusById.get(id);
      return st ? { kind: "apt", id, name: st.name || id, versions: aptVersionList([], { installed: st.version }) } : null;
    }
    if (e.app) return { kind: "ipa", id, name: e.row.name, key: e.row.key, sourceUrl: e.stanza.ipa?.sourceUrl ?? null,
      versions: altVersionList(e.app, e.ios) };
    const offers = [];
    for (const [k, { byId }] of sources) {
      if (!counts(k) || isAltKey(k)) continue;
      const o = byId.get(id);
      if (o) for (const st of [o.stanza, ...(o.older ?? [])]) offers.push({ key: k, stanza: st });
    }
    return { kind: "apt", id, name: e.row.name, versions: aptVersionList(offers, { candidate: e.stanza.version, installed: statusById.get(id)?.version }) };
  }

  // ---- Browse (F46): over what every list shows (hidden sections and, with the filter on, misfits left out) ----
  // B629: by section icon (browseSection); `genres` the App Store's for apps whose source gives no category.
  function categories(genres = null) {
    return mergeSections(visibleOf(ALL), { jailbroken: !appsOnly, genres });
  }

  function browse(category, genres = null) {
    if (appsOnly && JAILBREAK_CATEGORIES.has(category)) return [];
    const rows = visibleOf(ALL), known = knownSections(rows);
    return rows.filter((r) => browseSection(r, genres, known) === category).map(slim);
  }

  // B629: the bundle IDs of the apps whose source gives no category, for the App Store's genre.
  function noSectionBundles() {
    const rows = visibleOf(ALL), known = knownSections(rows);
    return [...new Set(rows.filter((r) => r.bundle && browseSection(r, null, known) === NO_SECTION).map((r) => r.bundle.toLowerCase()))];
  }

  // The date popular() and refine()'s newest rank by: the candidate's AltStore version date; APT has none.
  const dateOf = (id) => entries(ALL).get(id)?.stanza.ipa?.versions?.[0]?.date ?? null;

  // F455: an IPA app's real bundle ID, lower case (its row id may carry a `~name` suffix); null for a package.
  const bundleOf = (id) => entries(ALL).get(id)?.app?.bundleIdentifier?.toLowerCase() ?? null;
  const listedIn = () => {
    const lists = [...sources].filter(([k]) => counts(k)).map(([, { byId }]) => byId);
    return (id) => lists.reduce((n, byId) => n + (byId.has(id) ? 1 : 0), 0);
  };

  // F457: the App Store's stars for a row: none for a package, or an app not named as the App Store names it.
  const storeRating = (row, store) => {
    const id = store && bundleOf(row.id);
    const stars = id ? ratingOf(store, id) : null;
    return stars && isStoreName(row.name, store[id][2]) ? stars : null;
  };

  // `store`: App Store stars and name by bundle ID (core/applookup.js storeRatingsLoader).
  function popular({ limit = 50, ratings = null, installs = null, store = null } = {}) {
    const count = listedIn();
    const items = visibleOf(ALL).map((row) => ({
      row, sources: count(row.id), date: dateOf(row.id), rating: ratingOf(ratings, row.id), installs: installs?.[row.id] ?? 0,
      store: storeRating(row, store),
    }));
    return rankPopular(items, limit).map(({ row, sources: n }) => ({ ...slim(row), sources: n }));
  }

  // F455: the bundle IDs whose App Store stars Popular asks for: the IPA apps listed by most sources, then newest.
  // At most 500 (10 requests): Apple allows an address about 20 a minute, and app pages ask too.
  function storeCandidates(limit = 500) {
    const count = listedIn();
    const items = visibleOf(ALL).filter((row) => bundleOf(row.id)).map((row) => ({ row, sources: count(row.id), date: dateOf(row.id) }));
    return [...new Set(rankPopular(items, Infinity).map((i) => bundleOf(i.row.id)))].slice(0, limit);
  }

  // F450a: [id, url] of each id's http(s) SileoDepiction (rows don't carry it), for the Rating sort's fallback.
  function depictionUrls(ids = []) {
    const all = entries(ALL), out = [];
    for (const id of ids) {
      const url = String(all.get(id)?.stanza.sileodepiction ?? "").trim();
      if (/^https?:\/\//i.test(url)) out.push([id, url]);
    }
    return out;
  }

  // F124, Browse's Free Apps / Tweaks / Themes: the free rows of that kind (freeKind), by name. Tweaks and Themes
  // are empty while Not Jailbroken.
  function free(kind) {
    if (appsOnly && kind !== "apps") return [];
    return visibleOf(ALL).filter((r) => !r.paid && freeKind(r) === kind).map(slim);
  }

  // F124, Browse's Featured: `refs` ([{ key, id }], the sources' banners and AltStore featured apps, in order) ->
  // their rows, the source's own version (else All Sources'), each package once, hidden and unfit ones left out.
  function featured(refs = []) {
    const seen = new Set();
    const out = [];
    for (const ref of Array.isArray(refs) ? refs : []) {
      const id = ref?.id;
      if (typeof id !== "string" || seen.has(id)) continue;
      const e = (ref.key !== ALL && counts(ref.key) && sources.get(ref.key)?.byId.get(id)) || entries(ALL).get(id);
      if (!e || isHidden(e.row) || !listed(e.row) || misfit(e.row) || filteredOut(e.row) || systemTweak(e.row)) continue;
      seen.add(id);
      out.push(slim(e.row));
    }
    return out;
  }

  // F154, Browse's Collections (COLLECTIONS) and Tweak Roulette's pool (roulettePool), over what every list shows.
  function collectionRows(id) {
    const c = collection(id);
    if (!c || (appsOnly && c.jailbreak)) return [];
    if (c.id === "tvos") return tvosApps();
    return visibleOf(ALL).filter((r) => c.test(r)).map(slim);
  }

  // F624a: All Sources' apps with a tvOS build, and those whose build only another source's copy has (a newer iPhone
  // app under the same bundle ID outranks it there). That copy's row is marked `ownSource`: it opens in its source.
  function tvosApps() {
    const rows = visibleOf(ALL).filter((r) => r.tv);
    const have = new Set(rows.map((r) => r.id));
    const others = new Map(); // id -> the row with the newest tvOS build
    for (const [key, { byId }] of sources) {
      if (!inAll(key)) continue;
      for (const { row: r } of byId.values()) {
        if (!r.tv || have.has(r.id) || !listed(r) || filteredOut(r) || systemTweak(r) || misfit(r) || isHidden(r)) continue;
        const cur = others.get(r.id);
        if (!cur || compareVersions(cur.tv, r.tv) < 0) others.set(r.id, r);
      }
    }
    return [...rows.map(slim), ...[...others.values()].map((r) => ({ ...slim(r), ownSource: true }))].sort(compareNames);
  }
  // F426b: filters and a sort for any list already drawn (Browse's lists): `rows` as that list gave them, handed back
  // as they are (New's `change` and `seen` too). A source filter keeps what that source lists, also where the row
  // shown is another source's copy (so Newest Copy Only, on by default, doesn't count: it would take out every
  // such package); what else its own list leaves out stays out. The other filters test the row shown. Ties: newest by name, popular by
  // newest then name (rankPopular).
  function refine(rows, { section = null, source = null, installed = null, price = null, updated = null, platform = null, sort = null } = {}) {
    if (!Array.isArray(rows) || (source && !sources.has(source))) return [];
    const passes = filterTest({ section, installed, price, updated }, source || ALL);
    if (!passes) return [];
    let inSource = null;
    if (source) {
      // ids compare as that source's merge does (mergeMap): apps' bundle IDs as spelled, packages ignoring case
      const ids = [...entries(source).values()].map((e) => e.row)
        .filter((r) => listed(r) && !filteredOut(r) && !systemTweak(r) && !misfit(r) && !isHidden(r)).map((r) => r.id);
      inSource = appsOnly && !tweakKeys.has(source) ? new Set(ids) : new IdSet(ids);
    }
    let out = rows.filter((r) => passes(r) && (!inSource || inSource.has(r.id)));
    if (platform === "tvos") {
      const tv = tvCopies(source);
      out = out.filter(tv.has).map(tv.shown);
    }
    if (sort === "name") return out.sort(compareNames);
    if (sort === "newest") {
      const at = new Map(out.map((r) => [r, dateOf(r.id) ?? -Infinity]));
      return out.sort((a, b) => (at.get(a) === at.get(b) ? compareNames(a, b) : at.get(b) - at.get(a)));
    }
    if (sort === "popular") {
      const listed = sourceCounts();
      return rankPopular(out.map((row) => ({ row, sources: listed.get(row.id) ?? 0, date: dateOf(row.id) })), Infinity).map((i) => i.row);
    }
    return out;
  }
  function roulette({ per, genres = null } = {}) {
    return roulettePool(visibleOf(ALL), { jailbroken: !appsOnly, per, genres }).map((t) => ({ ...t, rows: t.rows.map(slim) }));
  }

  // Which of `names` the catalog has (for linking Depends on the package page): on a source, or installed (its
  // page then comes from the status stanza).
  const has = (names) => names.filter((n) => entries(ALL).has(n) || statusById.has(n));

  // F18: what stops `id` installing, in plain words (core/deps.js explain), resolved against every APT source's
  // packages (older versions too) and dpkg's status. The index is rebuilt when a source or the status file changes.
  let depCache = null; // { all, status, index }
  function deps(id, key = ALL) {
    const e = entryOf(id, key);
    const st = e?.stanza ?? statusById.get(id);
    if (!st || st.kind === "ipa") return null;
    return explain(st, { device, index: currentDepIndex() });
  }

  function currentDepIndex() {
    const all = entries(ALL);
    if (!depCache || depCache.all !== all || depCache.status !== statusById) {
      const available = [];
      for (const [k, { byId }] of sources) {
        if (!counts(k) || isAltKey(k)) continue;
        for (const o of byId.values()) for (const s of [o.stanza, ...(o.older ?? [])]) available.push({ stanza: s, key: k });
      }
      depCache = { all, status: statusById, index: depIndex({ available, installed: [...statusById.values()] }) };
    }
    return depCache.index;
  }

  // N4's Confirm sheet: apt's refusal (apt-get -s output) in F18's plain words, against the same index.
  const aptProblems = (output) => explainApt(output, { device, index: currentDepIndex() });

  // N4: for the queue's package ids, { id: { name, restart } }: the name to show, and whether any version of it
  // (installed, or any a source offers) depends on mobilesubstrate, so the console ends with Restart SpringBoard.
  function queueInfo(ids = []) {
    const all = entries(ALL);
    const out = {};
    for (const id of ids) {
      const e = all.get(id);
      const st = statusById.get(id);
      const stanzas = [st, e?.stanza, ...(e?.older ?? [])];
      for (const [k, { byId }] of sources) {
        if (isAltKey(k)) continue;
        const o = byId.get(id);
        if (o && o !== e) stanzas.push(o.stanza, ...(o.older ?? []));
      }
      const kind = packageKind(stanzas); // F151: what the console's finish button does for it
      out[id] = { name: e?.row.name ?? (st ? installedPkgs?.find((r) => r.id === st.package)?.name : null) ?? null, restart: needsRestart(stanzas), kind };
    }
    return out;
  }

  // F234: what the queue run needs for each package apt's plan changes: the stanza of that version (its download
  // link, hashes, size and dependencies) from any source, and dpkg's version of every name those depend on.
  function runInfo(items = []) {
    const all = entries(ALL);
    const out = { installed: {} };
    const names = new Set();
    for (const { id, version = null } of items) {
      const e = all.get(id);
      let st = null;
      for (const [k, { byId }] of sources) {
        if (isAltKey(k)) continue;
        const o = byId.get(id);
        if (!o) continue;
        st = [o.stanza, ...(o.older ?? [])].find((s) => !version || s.version === version) ?? null;
        if (st?.debUrl) break;
      }
      if (!st) { out[id] = { name: e?.row.name ?? null }; continue; }
      const { sha256, md5sum } = stanzaHashes(st);
      out[id] = { name: e?.row.name ?? st.name ?? null, debUrl: st.debUrl ?? null, sha256, md5sum,
        size: Number(st.size) > 0 ? Number(st.size) : null, depends: st.depends ?? null, preDepends: st.preDepends ?? st["pre-depends"] ?? null };
      for (const g of [...parseRelations(out[id].depends), ...parseRelations(out[id].preDepends)]) for (const r of g) names.add(r.name);
    }
    for (const n of names) { const v = statusById.get(n)?.version; if (v) out.installed[n] = v; }
    return out;
  }

  // Every (source, id, candidate version) loaded: what the Changes tab files on a refresh (core/changes.js).
  // F51: AltStore apps add every runnable versions[] entry with its date, [key, id, version, date], so the tab
  // files them under the day they came out (and an app with an older version shows as Updated).
  // F661: `keys` narrows it to those sources (the ones that landed since the last filing).
  function versions(keys = null) {
    const out = [];
    for (const k of keys ?? sources.keys()) {
      for (const e of sources.get(k)?.byId.values() ?? []) {
        const id = e.row.id;
        const vs = e.stanza.ipa?.versions;
        if (!Array.isArray(vs) || !vs.length) { out.push([k, id, e.stanza.version ?? ""]); continue; }
        for (const v of vs) if (!v.fromGithub) out.push([k, id, v.version ?? "", v.date ?? null]); // F650: nothing new came out
      }
    }
    return out;
  }

  // ---- installed packages (F7): dpkg's status file, matched against every source's candidate ----
  let installedPkgs = null; // parseStatus rows, or null before a status file came
  let statusById = new IdMap(); // id -> status stanza, for the package page of packages no source carries (F27)

  function setInstalled(text) {
    if (text == null) {
      installedPkgs = null;
      statusById = new IdMap();
      return -1;
    }
    const stanzas = installedStanzas(text);
    statusById = new IdMap(stanzas.map((st) => [st.package, st]));
    installedPkgs = parseStatus(text, stanzas);
    return installedPkgs.length;
  }

  // The package page's answer for an installed package no source carries: the status stanza itself (name,
  // version, description, Author, Depends...), with no source, no other versions and nothing to download.
  function installedOnly(id) {
    const st = statusById.get(id);
    if (!st) return null;
    const p = installedPkgs.find((r) => r.id === st.package);
    const row = { id: p.id, name: p.name, short: p.short, version: p.version, section: p.section, icon: p.icon ?? null, key: null, author: p.author,
      compat: device ? compatCode(st, device) : null };
    return { stanza: st, key: null, row, others: [], installedOnly: true };
  }

  // The installed list as rows: the status file's own fields (name, version, description), with the source's
  // icon, key and spelling of the id (B407: Oreo, dpkg's is oreo) where a source carries the package, so the row's
  // icon and package page work.
  function installed() {
    if (!installedPkgs) return null;
    const all = entries(ALL);
    return installedPkgs.map((p) => {
      const e = all.get(p.id);
      return { id: e?.row.id ?? p.id, name: p.name, short: p.short, version: p.version, section: p.section,
        icon: e?.row.icon ?? p.icon ?? null, key: e?.row.key ?? null, author: p.author, installed: p.version, held: p.held, tier: p.tier, // F127; F569: dpkg's own Icon when no source has it
        purpose: e?.row.purpose ?? (statusById.has(p.id) ? purposeOf(statusById.get(p.id)) : null),
        size: installedBytes(statusById.get(p.id)),
        compat: e ? e.row.compat : (device && statusById.has(p.id) ? compatCode(statusById.get(p.id), device) : null) };
    });
  }

  // Every source counts (not just visible sections): an upgrade in a hidden section is still an upgrade.
  function upgrades(holds = [], opts = {}) {
    if (!installedPkgs) return { available: [], ignored: [] };
    const all = entries(ALL);
    return findUpgrades(installedPkgs, (id) => { const e = all.get(id); return e ? slim(e.row) : null; }, holds, opts);
  }

  // F597: how many of a source's tweaks Lite can use with App Tweaks Only on, whatever the other switches, hidden
  // sections and authors, blocks and Works on My Phone leave out.
  function liteUsable(key) {
    let n = 0;
    for (const { row: r } of entries(key).values()) if (!r.jailbreakOnly && listed(r) && (!tweakKeys.has(key) || r._app) && !systemTweak(r) && !filteredOut(r) && !misfit(r)) n++; // B704: what the badge counts (Source Filters, Works on My Phone)
    return n;
  }

  return { ghApps, addGhBuilds, tvHints, liteUsable, load, loadAlt, altSource, remove, setHidden, setHiddenAuthors, setBlocked, sections, list, search, author, package: pkg, appPackage, history, has, versions, row, keys: () => [...sources.keys()],
    categories, browse, noSectionBundles, popular, free, featured, collection: collectionRows, refine, roulette, depictionUrls, storeCandidates,
    setInstalled, installed, upgrades, setDevice, setIpaInfo, setFilters, setTweakVerdicts, setTweakKnown, shows,
    deps, aptProblems, queueInfo, runInfo };
}

// F104: a status stanza's Installed-Size (dpkg writes KiB) in bytes, or null.
export function installedBytes(st) {
  const n = Number(String(st?.["installed-size"] ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1024) : null;
}

// Runs a catalog operation by name: the worker's entry point. Unknown ops throw.
export function runCatalog(catalog, op, args = []) {
  const f = { load: catalog.load, loadAlt: catalog.loadAlt, altSource: catalog.altSource, remove: catalog.remove, sections: catalog.sections, list: catalog.list,
    search: catalog.search, author: catalog.author, package: catalog.package, appPackage: catalog.appPackage, history: catalog.history, has: catalog.has, keys: catalog.keys, row: catalog.row,
    versions: catalog.versions, setHidden: catalog.setHidden, setHiddenAuthors: catalog.setHiddenAuthors, setBlocked: catalog.setBlocked, setInstalled: catalog.setInstalled,
    installed: catalog.installed, upgrades: catalog.upgrades, setDevice: catalog.setDevice, setIpaInfo: catalog.setIpaInfo, setFilters: catalog.setFilters,
    setTweakVerdicts: catalog.setTweakVerdicts, setTweakKnown: catalog.setTweakKnown, shows: catalog.shows,
    categories: catalog.categories, browse: catalog.browse, noSectionBundles: catalog.noSectionBundles, popular: catalog.popular, free: catalog.free, featured: catalog.featured,
    collection: catalog.collection, refine: catalog.refine, roulette: catalog.roulette, depictionUrls: catalog.depictionUrls, storeCandidates: catalog.storeCandidates,
    deps: catalog.deps, aptProblems: catalog.aptProblems, queueInfo: catalog.queueInfo, runInfo: catalog.runInfo,
    liteUsable: catalog.liteUsable, tvHints: catalog.tvHints, ghApps: catalog.ghApps, addGhBuilds: catalog.addGhBuilds }[op];
  if (!f) throw new Error(`unknown catalog op ${op}`);
  return f(...args);
}
