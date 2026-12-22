// B696: the Open banner. content.js opens a mapped site's app once per URL a tab, and never from a link within the
// site; on every page of a mapped domain where that redirect was skipped, this offers the app again at the top of the
// page, like Safari's Smart App Banner: the app's name and icon, Open (rules.js's target) and a close button that
// hides it for the tab. Drawn in a shadow root so the site's CSS can't touch it. The map may carry a `name` and an
// `icon` (URL or data: URL) per app; without them the banner names the site.
// SPDX-License-Identifier: GPL-3.0-or-later
(function (root) {
  const closedKey = "ifizbox.links.closed";

  // What the banner shows for this page, or null. `skipped`: the automatic open did not run on this page (tried
  // already, or a link within the site); `closed`: the banner was closed in this tab.
  function plan(href, map, { skipped, closed } = {}) {
    if (!skipped || closed) return null;
    const m = root.ifizboxLinkMatch?.(href, map);
    if (!m) return null;
    let host = "";
    try { host = new URL(href).hostname.replace(/^www\./, ""); } catch { return null; }
    const name = typeof m.app?.name === "string" && m.app.name ? m.app.name : host;
    const icon = typeof m.app?.icon === "string" && /^(https:|data:image\/)/.test(m.app.icon) ? m.app.icon : null;
    return { id: m.id, name, icon, target: m.target };
  }

  const css = `
    :host { all: initial; display: block; position: relative; z-index: 2147483647; }
    .bar { box-sizing: border-box; display: flex; align-items: center; gap: 10px; padding: 8px 10px; min-height: 56px;
      background: #f2f2f7; color: #000; border-bottom: 1px solid #c8c7cc;
      font: 13px/1.25 -apple-system, "Helvetica Neue", sans-serif; }
    .x { all: unset; box-sizing: border-box; width: 28px; height: 28px; text-align: center; line-height: 26px;
      font-size: 22px; color: #8e8e93; cursor: pointer; }
    .icon { width: 40px; height: 40px; border-radius: 9px; object-fit: cover; flex: none; }
    .t { flex: 1; min-width: 0; } .t b { display: block; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .t span { color: #8e8e93; }
    .open { all: unset; box-sizing: border-box; padding: 5px 14px; border-radius: 14px; background: #007aff; color: #fff;
      font-weight: 600; font-size: 15px; cursor: pointer; }
    @media (prefers-color-scheme: dark) { .bar { background: #1c1c1e; color: #fff; border-color: #38383a; } }`;

  // Draws the banner above the page's content and moves the page's own top-fixed elements below it. Returns remove().
  function show(doc, p, onClose) {
    const host = doc.createElement("ifizbox-open-banner");
    const sh = host.attachShadow({ mode: "closed" });
    const st = doc.createElement("style"); st.textContent = css;
    const bar = doc.createElement("div"); bar.className = "bar";
    const x = doc.createElement("button"); x.className = "x"; x.textContent = "\u00d7"; x.setAttribute("aria-label", "Close");
    // B707: no icon, no placeholder: an <img> only when there is a picture, taken out again if it can't be drawn
    let ic = null;
    if (p.icon) {
      ic = doc.createElement("img"); ic.className = "icon"; ic.setAttribute("alt", ""); ic.src = p.icon;
      ic.addEventListener("error", () => ic.remove());
    }
    const t = doc.createElement("div"); t.className = "t";
    const b = doc.createElement("b"); b.textContent = p.name;
    const sub = doc.createElement("span"); sub.textContent = "Open in the app";
    t.append(b, sub);
    const open = doc.createElement("button"); open.className = "open"; open.textContent = "Open";
    bar.append(...[x, ic, t, open].filter(Boolean)); sh.append(st, bar);
    open.addEventListener("click", () => { root.location.href = p.target; });
    const moved = [];
    const remove = () => {
      host.remove();
      for (const [el, top] of moved) el.style.top = top;
      moved.length = 0;
    };
    x.addEventListener("click", () => { remove(); onClose?.(); });
    doc.documentElement.insertBefore(host, doc.body ?? doc.documentElement.firstChild);
    // A header fixed to the top edge would sit over the banner: push it down by the banner's height.
    const h = host.getBoundingClientRect().height;
    if (h > 0) {
      for (const el of doc.querySelectorAll("body *")) {
        if (moved.length > 20) break;
        const cs = root.getComputedStyle(el);
        if (cs.position === "fixed" && parseFloat(cs.top) === 0 && el.getBoundingClientRect().height < root.innerHeight / 2) {
          moved.push([el, el.style.top]);
          el.style.top = h + "px";
        }
      }
    }
    return remove;
  }

  // For content.js: show the banner when the page is mapped; waits for the body to exist.
  function run(map, skipped) {
    let closed = false;
    try { closed = sessionStorage.getItem(closedKey) === "1"; } catch {}
    const p = plan(root.location.href, map, { skipped, closed });
    if (!p) return;
    const go = () => show(document, p, () => { try { sessionStorage.setItem(closedKey, "1"); } catch {} });
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go, { once: true });
  }

  // B711: the first automatic open per app asks first, in an iOS 6 style alert: Open / Stay in Safari. `m` is the
  // rules.js match; answer("open" | "stay") is called once, and the alert goes.
  const askCss = `
    :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: flex; align-items: center;
      justify-content: center; background: rgba(0,0,0,.4); font: 13px/1.25 Helvetica, -apple-system, sans-serif; }
    .a { width: 270px; border-radius: 10px; overflow: hidden; color: #fff; text-align: center;
      background: linear-gradient(#5a6b8c, #2b3a5c); border: 2px solid #fff; box-shadow: 0 4px 12px rgba(0,0,0,.7); }
    .a h1 { margin: 0; padding: 16px 12px 4px; font-size: 18px; text-shadow: 0 -1px 0 rgba(0,0,0,.6); }
    .a p { margin: 0; padding: 0 12px 16px; }
    .r { display: flex; gap: 8px; padding: 0 10px 10px; }
    .r button { all: unset; flex: 1; box-sizing: border-box; height: 42px; line-height: 42px; border-radius: 8px;
      font-size: 17px; font-weight: bold; background: linear-gradient(#fdfdfd, #bcc0c8); color: #000; cursor: pointer; }
    .r .go { background: linear-gradient(#6a8fd8, #1f4ea0); color: #fff; }`;
  function ask(m, answer) {
    let host = null;
    const done = (v) => { host?.remove(); answer(v); };
    const go = () => {
      const name = typeof m.app?.name === "string" && m.app.name ? m.app.name : "the app";
      host = document.createElement("ifizbox-open-ask");
      const sh = host.attachShadow({ mode: "closed" });
      const st = document.createElement("style"); st.textContent = askCss;
      const a = document.createElement("div"); a.className = "a";
      const h = document.createElement("h1"); h.textContent = "Open in \u201c" + name + "\u201d?";
      const p = document.createElement("p"); p.textContent = "Your choice is remembered for this app.";
      const r = document.createElement("div"); r.className = "r";
      const stay = document.createElement("button"); stay.textContent = "Stay in Safari";
      const open = document.createElement("button"); open.className = "go"; open.textContent = "Open";
      stay.addEventListener("click", () => done("stay"));
      open.addEventListener("click", () => done("open"));
      r.append(stay, open); a.append(h, p, r); sh.append(st, a);
      document.documentElement.append(host);
    };
    if (document.body) go(); else document.addEventListener("DOMContentLoaded", go, { once: true });
  }

  root.ifizboxBanner = { plan, show, run, ask };
})(globalThis);
