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
    // B717: a link may come from the page's own meta tag (rules.js), so match only once the page is parsed.
    const find = () => globalThis.ifizboxLinkMatch(here, map);
    const banner = () => { if (map?.banner !== false) globalThis.ifizboxBanner.run(map, true); }; // F604: the app's switch turns the banner off
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", banner, { once: true }); else banner();
    // B722: the page's own "Open <app>" button, top "Open" banner and App Store links lead to the App Store when the app
    // is re-signed (no universal-link claim): a tap on one opens the app's link instead.
    document.addEventListener("click", (ev) => {
      const el = ev.target?.closest?.("a,button,[role=button]");
      if (!el) return;
      const text = String(el.textContent ?? "").trim();
      const href = String(el.getAttribute?.("href") ?? "");
      // B723: Instagram's real "Open app" link goes to applink.instagram.com (a universal link, which a re-signed app doesn't claim)
      const store = /^https?:\/\/((apps|itunes)\.apple\.com|applink\.instagram\.com)\//i.test(href) || /^itms-apps?:/i.test(href);
      if (!store && !/^open(\s+(in\s+)?(the\s+)?[^\s]+(\s+app)?)?$/i.test(text)) return;
      const m = find();
      if (!m) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      location.assign(m.target);
    }, true);
    // B721: Like and other buttons of the web reel page have no link: a script goes to applink.instagram.com, which a
    // re-signed app doesn't claim, so it redirects to a launch_app_store=true page that opens the app and then the App
    // Store. That navigation is stopped and the app's link opens instead. (Navigation API: Safari 26.2 and later.)
    window.navigation?.addEventListener("navigate", (ev) => {
      let u;
      try { u = new URL(ev.destination.url); } catch { return; }
      if (u.hostname !== "applink.instagram.com" && !u.searchParams.has("launch_app_store")) return;
      const m = ev.cancelable && globalThis.ifizboxLinkMatch(u.href, map);
      if (!m) return;
      ev.preventDefault();
      location.assign(m.target);
    });
    if (skipped) return;
    const open = () => {
      const m = find();
      if (!m) return;
      try { sessionStorage.setItem(tried, here); } catch { return; }
      location.assign(m.target);
    };
    const later = () => setTimeout(open, settle);
    if (document.readyState === "complete") later(); else window.addEventListener("load", later, { once: true });
  }).catch((e) => { try { sessionStorage.setItem("ifizbox.links.error", String(e?.message ?? e)); } catch {} });
})();
