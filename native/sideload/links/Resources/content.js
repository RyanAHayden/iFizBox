// F600a: at document_start in every page's top frame: a page on a domain an installed re-signed app claims opens in that
// app (rules.js). As a universal link would: only when the page came from another site or from outside Safari
// (Messages, Mail), never on a link within the site. Once per URL a tab: back in Safari after the app didn't open (or
// after the app), the page stays.
// B696: wherever that open is skipped, the page of a mapped domain gets the Open banner (banner.js) instead.
// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  if (window.top !== window) return;
  const here = location.href;
  const tried = "ifizbox.links.tried";
  let skipped = false;
  try { if (sessionStorage.getItem(tried) === here) skipped = true; } catch { return; }
  try { if (document.referrer && new URL(document.referrer).hostname === location.hostname) skipped = true; } catch {}
  browser.runtime.sendMessage({ type: "map" }).then((map) => {
    if (skipped) { globalThis.ifizboxBanner.run(map, true); return; }
    const to = globalThis.ifizboxLinkTarget(here, map);
    if (!to) return;
    try { sessionStorage.setItem(tried, here); } catch { return; }
    location.href = to;
  }).catch(() => {});
})();
