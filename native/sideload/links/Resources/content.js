// F600a: at document_start in every page's top frame: a page on a domain an installed re-signed app claims opens in that
// app (rules.js). As a universal link would: only when the page came from another site or from outside Safari
// (Messages, Mail), never on a link within the site. Once per URL a tab: back in Safari after the app didn't open (or
// after the app), the page stays.
// B696/B697b: every page of a mapped domain gets the Open banner (banner.js), the automatic open or not: after the open
// the page stays in Safari, and the banner is what the person finds on the way back.
// A failure to get the map is kept in the tab's sessionStorage (ifizbox.links.error), where a Web Inspector can read it.
// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  if (window.top !== window) return;
  const here = location.href;
  const tried = "ifizbox.links.tried";
  let skipped = false;
  try { if (sessionStorage.getItem(tried) === here) skipped = true; } catch { return; }
  try { if (document.referrer && new URL(document.referrer).hostname === location.hostname) skipped = true; } catch {}
  browser.runtime.sendMessage({ type: "map" }).then((map) => {
    if (map?.banner !== false) globalThis.ifizboxBanner.run(map, true); // F604: the app's switch turns the banner off
    if (skipped) return;
    const m = globalThis.ifizboxLinkMatch(here, map);
    if (!m) return;
    // B711: the first automatic open per app asks (banner.js ask); the answer is kept per bundle ID
    const key = "ifizbox.links.answer." + m.id;
    const open = () => { try { sessionStorage.setItem(tried, here); } catch { return; } location.href = m.target; };
    return browser.storage.local.get(key).then((s) => {
      const a = s?.[key];
      if (a === "open") return open();
      if (a === "stay") return;
      globalThis.ifizboxBanner.ask(m, (answer) => {
        const set = browser.storage.local.set({ [key]: answer });
        if (answer === "open") open();
        return set;
      });
    });
  }).catch((e) => { try { sessionStorage.setItem("ifizbox.links.error", String(e?.message ?? e)); } catch {} });
})();
