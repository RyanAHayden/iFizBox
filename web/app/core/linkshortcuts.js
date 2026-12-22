// Link Shortcuts, in the sideload app: a re-signed app loses its universal links (the site's apple-app-site-association
// names only the app maker's team ID), so its site's links open in Safari. A share-sheet Shortcut rewrites them to the
// app's own URL scheme, which still works. The table is by the original bundle ID; each Shortcut is a plist in
// tools/shortcuts/ (signed by sign.sh into web/app/shortcuts/<file>.shortcut) and the native side adds it through the
// share sheet (native/sideload/vpn/App/LinkShortcutBridge.swift, whose table names the same keys and files).
// SPDX-License-Identifier: GPL-3.0-or-later

//   key: the plist's name and the bridge's; file: the signed file, and the name Shortcuts gives it
//   row: the app page's row; footer: its hint
export const LINK_SHORTCUTS = {
  "com.google.ios.youtube": {
    key: "open-in-youtube",
    file: "Open in YouTube",
    row: "Open YouTube Links in This App",
    footer: "Adds a Shortcut to the Share menu that opens YouTube links in this app instead of Safari.",
  },
};

// The Shortcut for an app, by any of its bundle IDs (the installed one, then the source's or the original one); null: none.
export function linkShortcutFor(...bundleIds) {
  for (const id of bundleIds) if (id && Object.hasOwn(LINK_SHORTCUTS, id)) return LINK_SHORTCUTS[id];
  return null;
}

// What the Open in YouTube Shortcut does to a shared link (tools/shortcuts/open-in-youtube.plist's three Replace
// Texts, in order; test_linkshortcuts reads them from the plist and checks they agree).
export const YOUTUBE_RULES = [
  [/^\s*https?:\/\/(?:www\.)?youtu\.be\/([A-Za-z0-9_-]+)[?&]?/i, "https://www.youtube.com/watch?v=$1&"],
  [/^\s*https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]+)[?&]?/i, "https://www.youtube.com/watch?v=$1&"],
  [/^\s*https?:\/\/(?:www\.|m\.)?youtube\.com\//i, "youtube://www.youtube.com/"],
];
export const youtubeAppLink = (url) => YOUTUBE_RULES.reduce((s, [find, put]) => s.replace(find, put), String(url));

// The share sheet, where Shortcuts opens Add Shortcut: {opened}. Rejects "missing: …" while the signed file isn't in
// the build, "unavailable: …" outside the sideload app.
export const addLinkShortcut = (native, entry) => native.call("linkshortcut.add", { key: entry.key });
