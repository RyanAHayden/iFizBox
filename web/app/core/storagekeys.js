// The names of everything the web app keeps under `ifizbox.*` (localStorage, sessionStorage), in one place, for the
// readers and writers alike (core/storagekeys.test.js fails an `ifizbox.` literal anywhere else). theme-boot.js is a
// classic script that can't import this, so it spells its four; the same test holds them to these. Pure, no imports.

// A setting is kept at PREFIX + its id (core/settings.js); the ids read outside the settings store are named below.
export const PREFIX = "ifizbox.";

export const KEYS = Object.freeze({
  // Settings read or written by name
  addToAppPending: "ifizbox.addToAppPending", // F665b: tweaks kept for an app Add to App has queued
  appearance: "ifizbox.appearance",
  arch: "ifizbox.arch",
  darkTheme: "ifizbox.darkTheme",
  device: "ifizbox.device",
  installRoute: "ifizbox.installRoute",
  keepBundleId: "ifizbox.keepBundleId",
  lightTheme: "ifizbox.lightTheme",
  selfUpdateAlerts: "ifizbox.selfUpdateAlerts",
  style: "ifizbox.style",
  tweakIndexRefresh: "ifizbox.tweakIndexRefresh",
  upgradeNotifications: "ifizbox.upgradeNotifications",

  // The settings store's own lists
  appHolds: "ifizbox.appHolds",
  autoMarked: "ifizbox.autoMarked",
  blockedPackages: "ifizbox.blockedPackages",
  linksAsked: "ifizbox.linksAsked", // F603: bundle IDs already asked about Open Links
  linksAskedExisting: "ifizbox.linksAskedExisting", // F605: the one first-launch ask about apps already installed was made
  blockHolds: "ifizbox.blockHolds",
  hiddenAuthors: "ifizbox.hiddenAuthors",
  hiddenSections: "ifizbox.hiddenSections",
  holds: "ifizbox.holds",
  ignoredVersions: "ifizbox.ignoredVersions",
  lastRefresh: "ifizbox.lastRefresh",
  listFilters: "ifizbox.listFilters", // F617: the Filter panel's choices, shared by every list
  queueHintHeld: "ifizbox.queueHintHeld",
  recentSearches: "ifizbox.recentSearches",
  sourceFilters: "ifizbox.sourceFilters",

  // Everything else
  account: "ifizbox.account",
  appleTv: "ifizbox.appletv", // F612c: the paired TVs as last seen, and what was installed on them
  asc: "ifizbox.asc",
  ascProfiles: "ifizbox.asc.profiles",
  bringCertificate: "ifizbox.bringCertificate",
  canisterRepos: "ifizbox.canisterRepos",
  cellularShortcut: "ifizbox.cellularShortcut",
  consoleLogs: "ifizbox.consoleLogs",
  encryptedApps: "ifizbox.encryptedApps",
  essential: "ifizbox.essential",
  exposureSeen: "ifizbox.exposureSeen",
  firstVisit: "ifizbox.firstVisit",
  freeid: "ifizbox.freeid",
  freeidAnisette: "ifizbox.freeid.anisette",
  freeidAsked: "ifizbox.freeid.asked",
  freeidBundled: "ifizbox.freeid.bundled",
  freeidInstalled: "ifizbox.freeid.installed",
  freeidKey: "ifizbox.freeid.key",
  freeidSession: "ifizbox.freeid.session",
  freeidWait: "ifizbox.freeid.wait",
  hiddenTweakSources: "ifizbox.hiddenTweakSources",
  ipaHashes: "ifizbox.ipaHashes",
  jailbreakName: "ifizbox.jailbreakName",
  keptEmptySources: "ifizbox.keptEmptySources",
  lastVersion: "ifizbox.lastVersion",
  lists: "ifizbox.lists", // F645: the last good lists.json fetched, and when (core/livelists.js)
  myIpas: "ifizbox.myIpas",
  notIphoneDismissed: "ifizbox.notIphoneDismissed",
  onCellular: "ifizbox.onCellular",
  originalWarned: "ifizbox.originalWarned",
  otherLinks: "ifizbox.otherLinks",
  patchSnoozed: "ifizbox.patchSnoozed",
  push: "ifizbox.push",
  pushRenamedWarned: "ifizbox.push.renamedWarned",
  pushUserOff: "ifizbox.push.userOff",
  pushWatch: "ifizbox.push.watch",
  quietPairingCheck: "ifizbox.quietPairingCheck",
  restoreShortcut: "ifizbox.restoreShortcut",
  reviewToken: "ifizbox.reviewToken",
  renewPending: "ifizbox.renewPending",
  roulette: "ifizbox.roulette",
  routeFailure: "ifizbox.routeFailure",
  savedIpaFrom: "ifizbox.savedIpaFrom",
  selfupdate: "ifizbox.selfupdate",
  selfupdatePending: "ifizbox.selfupdate.pending",
  signingServer: "ifizbox.signingServer",
  signMemory: "ifizbox.signMemory",
  signMemoryStreaming: "ifizbox.signMemory.streaming",
  siteSigned: "ifizbox.siteSigned",
  sourceOrder: "ifizbox.sourceOrder",
  sourceVotes: "ifizbox.sourceVotes", // F619
  swipeHint: "ifizbox.swipeHint",
  themePreviewSplit: "ifizbox.themePreviewSplit",
  transferDone: "ifizbox.transferDone",
  trustedSources: "ifizbox.trustedSources",
  tweakInfo: "ifizbox.tweakInfo",
  newSources: "ifizbox.newSources", // F513
  udid: "ifizbox.udid",
  udidPending: "ifizbox.udid.pending",
  webBuild: "ifizbox.webBuild",
  websiteInstalls: "ifizbox.websiteInstalls",
  sharedAppSource: "ifizbox.sharedAppSource",
  whyOpened: "ifizbox.whyOpened",
  wishlist: "ifizbox.wishlist",
});

// Families: the key is the prefix plus an id, a URL or a number.
export const KEY_PREFIXES = Object.freeze({
  appIcon: "ifizbox.appicon.",
  appLookup: "ifizbox.applookup.",
  depDescription: "ifizbox.depdesc.",
  featured: "ifizbox.featured:",
  guideSteps: "ifizbox.guideSteps.",
  ghBuild: "ifizbox.ghbuild.",
  ipaInfo: "ifizbox.ipainfo.",
  payment: "ifizbox.payment:",
  previews: "ifizbox.previews.",
  storeGenres: "ifizbox.storegenres.", // B644
  storeRatings: "ifizbox.storeratings.",
});
