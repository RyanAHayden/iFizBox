// Recommended (F45, Sources > Manage > Recommended): the curated sources, one tap to add. F52 dropped the games: this
// page lists sources; a recommended game is a package and belongs on Home's Browse/Featured. This is the
// one place the list is described; its entries live in ../lists.json (F645, core/livelists.js): add, drop or reword
// one there, change the file's `updated`, and a merge reaches every app and the website.
//
//   source: { kind: "source", url, name, why, jailbreak?, for?, identifier? }   jailbreak: an APT repo (hidden on Not
//                                                                 Jailbroken); for: the jailbreaks it suits (F19)
//   identifier   B273: an AltStore source's own `identifier`, read from its JSON (2026-11-21), so the row shows Added
//                when the list has that source under another URL; none where the JSON has none (Manic EMU, Cyanide)
//   tag: "dev" | "modded"   F327: every AltStore source says which kind it is: from the developer (the app's own
//                           makers, or a team's pick of open-source apps) or modded apps (a store app with a tweak
//                           built in, from that mod's own maintainer). Never a source of cracked or decrypted paid
//                           apps.
//
// F142: the list is what today's package managers and sideloaders ship, read from their source (lists.json's `checked`
// is when):
//   APT (the jailbreak build, above its AltStore sources)  Sileo's first-run repos (Sileo RepoManager.swift: Havoc, Chariz); Zebra's own repo
//       (ZBBaseSource zebraSource) and its "utility" sources for palera1n and Dopamine (ElleKit, palera1n; its
//       community list, api.getzbra.com/sources.json, is gone: 404); Dopamine's default.sources (Chariz, Havoc,
//       ElleKit). Procursus and BigBoss are dist repos, which Recommended can't add, and every rootless jailbreak's
//       bootstrap adds Procursus already.
//   AltStore (the sideload IPA and the website): AltStore's and SideStore's own built-in sources, Feather's own, and
//       every source both Feather's recommended list (Feather SourcesAddView.swift) and SideStore's defaults
//       (sidestore.io/default-sources) carry. AltStore's recommended collections (cdn.altstore.io
//       recommended-sources.json) are EU marketplace (PAL) sources, which a sideloaded app can't install from.
//   FIZL0's own source stays, as the user asked. Every `why` says what the source actually carries, read from its
//   Packages or source.json on the file's `checked` date with tools/recommended_check.py (which re-checks them all).
//   RyukGram was asked for by the user (2026-11-18): tweaked-app sources, each from the app's own maintainer or its
//   README.
import { KEYS } from "./storagekeys.js";

export { RECOMMENDED as RECOMMENDED_SOURCES } from "./livelists.js";

// ---- F19: recommended for the jailbreak ------------------------------------------------------------------------
// An APT entry's `for` names the jailbreaks it suits. Where each list comes from (read 2026-11-17):
//   dopamine  Dopamine's own default.sources (opa334/Dopamine DOBootstrapper.m): Chariz, Havoc, BigBoss, ElleKit.
//             BigBoss is a dist repo (stable/main), which Recommended can't add yet, so it is left out here.
//   palera1n  palera1n's loader config (palera.in/loader.json, "repositories"): repo.palera.in and ElleKit; Havoc
//             and Chariz for tweaks, since its bootstrap adds no store.
//   nathanlr  a semi-jailbreak (verygenericname/nathanlr) whose app writes no apt sources: the rootless stores.
// `other` (no jailbreak picked or found) gets every APT entry, as before F19.

export const JAILBREAKS = [
  { id: "dopamine", name: "Dopamine" },
  { id: "palera1n", name: "palera1n" },
  { id: "nathanlr", name: "nathanlr" },
  { id: "other", name: "Other" },
];

// Which jailbreak set up apt, from its source files ([{ path, text }], backend-native aptSourceFiles): palera1n's
// loader writes sources.list.d/palera1n.sources, Dopamine writes sources.list.d/default.sources holding its four
// repos. null when neither is there (nathanlr, an older jailbreak, the site).
export function detectJailbreak(files) {
  const list = Array.isArray(files) ? files : [];
  const name = (f) => String(f?.path ?? "").split("/").pop();
  if (list.some((f) => name(f) === "palera1n.sources")) return "palera1n";
  const dopamine = ["repo.chariz.com", "havoc.app", "ellekit.space"];
  if (list.some((f) => name(f) === "default.sources" && dopamine.every((h) => String(f?.text ?? "").includes(h)))) return "dopamine";
  return null;
}

// F56: the jailbreak from the marker files under the jbroot (Bridge.swift app.info `markers`, names relative to the
// jbroot). A sure answer where detectJailbreak guesses from apt files: nathanlr first, since it also writes
// .installed_dopamine; palera1n by its loader's dotfile, bootstrap or sources file; NekoJB and xia0o0o0o's jailbreak
// (which write .installed_dopamine too, so Dopamine's own app skips them) are "other"; then Dopamine. null when
// none is there (an older shell without `markers`, a rootful jailbreak, the site).
export function jailbreakFromMarkers(markers) {
  const has = new Set((Array.isArray(markers) ? markers : []).map((m) => String(m ?? "").replace(/^\/+/, "")));
  if (has.has(".installed_nathanlr")) return "nathanlr";
  if ([".installed_palera1n", ".palecursus_strapped", "etc/apt/sources.list.d/palera1n.sources"].some((m) => has.has(m))) return "palera1n";
  if (has.has(".installed_nekojb") || has.has(".xia0o0o0o_jb_installed")) return "other";
  if (has.has(".installed_dopamine")) return "dopamine";
  return null;
}

// The entries for a jailbroken phone: the APT entries whose `for` names the jailbreak (every one for "other"/null),
// then every AltStore source, FIZL0's own first: the jailbreak app installs IPAs too (user 2026-11-18), so
// Recommended holds both. The sideload IPA and the website get the AltStore ones only
// (recommendedRows' jailbroken: false).
export function recommendedFor(recs, jailbreak) {
  const all = Array.isArray(recs) ? recs : [];
  const any = !jailbreak || jailbreak === "other";
  const apt = all.filter((r) => r.jailbreak && (any || !r.for || r.for.includes(jailbreak)));
  const alt = all.filter((r) => !r.jailbreak);
  return [...apt, ...alt.filter((r) => r.own), ...alt.filter((r) => !r.own)];
}

// A pick saved by an earlier version's picker (localStorage) still wins over what is detected.
const JAILBREAK_KEY = KEYS.jailbreakName;
export function savedJailbreak(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(JAILBREAK_KEY);
    return JAILBREAKS.some((j) => j.id === v) ? v : null;
  } catch { return null; }
}
