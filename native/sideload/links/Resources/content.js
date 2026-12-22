// F600a: at document_start in every page's top frame: a page on a domain an installed re-signed app claims opens in that
// app (rules.js). As a universal link would: only when the page came from another site or from outside Safari
// (Messages, Mail), never on a link within the site. Once per URL a tab: back in Safari after the app didn't open (or
// after the app), the page stays.
// B696/B697b: every page of a mapped domain gets the Open banner (banner.js), the automatic open or not: after the open
// the page stays in Safari, and the banner is what the person finds on the way back.
// B716: no prompt of our own and no stored answer: the open waits for the page's load event and a short timeout, so it is
// not taken as part of the link's own tap and Safari asks its own "Open in the app?".
// A failure to get the map is kept in the tab's sessionStorage (ifizbox.links.error), where a Web Inspector can read it.
// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  if (window.top !== window) return;
  const here = location.href;
  const tried = "ifizbox.links.tried";
  const settle = 400; // ms after load
  let skipped = false;
  try { if (sessionStorage.getItem(tried) === here) skipped = true; } catch { return; }
  try { if (document.referrer && new URL(document.referrer).hostname === location.hostname) skipped = true; } catch {}
  browser.runtime.sendMessage({ type: "map" }).then((map) => {
    if (map?.banner !== false) globalThis.ifizboxBanner.run(map, true); // F604: the app's switch turns the banner off
    if (skipped) return;
    const m = globalThis.ifizboxLinkMatch(here, map);
    if (!m) return;
    const open = () => {
      try { sessionStorage.setItem(tried, here); } catch { return; }
      location.assign(m.target);
    };
    const later = () => setTimeout(open, settle);
    if (document.readyState === "complete") later(); else window.addEventListener("load", later, { once: true });
  }).catch((e) => { try { sessionStorage.setItem("ifizbox.links.error", String(e?.message ?? e)); } catch {} });
})();
