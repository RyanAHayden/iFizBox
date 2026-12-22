// F600a: content.js's map, from the native handler (SafariWebExtensionHandler: the App Group's linkmap.json), kept
// 15 seconds so a page load costs no native round trip each time.
// SPDX-License-Identifier: GPL-3.0-or-later
let cached = null;
let at = 0;

browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "map") return undefined;
  if (cached && Date.now() - at < 15000) return Promise.resolve(cached);
  return browser.runtime.sendNativeMessage("application.id", { type: "map" }).then((map) => {
    cached = map ?? { apps: {} };
    at = Date.now();
    return cached;
  });
});
