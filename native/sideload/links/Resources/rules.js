// F600a: which app link a page's URL becomes, for content.js (and rules.test.js under node). `map` is linkmap.json:
// {apps: {"<bundle id>": {domains: [...], schemes: [...]}}}. An app claims a host when one of its applinks: domains is
// the host ("*.example.com" claims example.com and its subdomains). Known sites get their app's own link form; any
// other page becomes scheme://host/path?query, a site's front page scheme:// alone. null: leave the page alone.
// SPDX-License-Identifier: GPL-3.0-or-later
(function (root) {
  const claims = (domain, host) => {
    if (domain.startsWith("*.")) { const base = domain.slice(2); return host === base || host.endsWith("." + base); }
    return domain === host;
  };

  // An Instagram post code (base 64, A-Z a-z 0-9 - _) as its decimal media ID; null when it is too long to be one.
  const igAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const igMediaID = (code) => {
    if (code.length > 11) return null;
    let n = 0n;
    for (const c of code) n = n * 64n + BigInt(igAlphabet.indexOf(c));
    return n.toString();
  };

  const ytID =/^[A-Za-z0-9_-]{6,20}$/;
  // host family -> (url, schemes) => link or undefined (undefined: use the generic form)
  const known = [
    { hosts: ["youtube.com", "youtu.be"], rule: (u, has) => {
      if (!has("youtube")) return undefined;
      const parts = u.pathname.split("/").filter(Boolean);
      let id = null;
      if (u.hostname.endsWith("youtu.be")) id = parts[0];
      else if (parts[0] === "watch") id = u.searchParams.get("v");
      else if (["shorts", "live", "embed", "v"].includes(parts[0])) id = parts[1];
      if (id && ytID.test(id)) {
        const t = u.searchParams.get("t");
        return `youtube://www.youtube.com/watch?v=${id}${t ? "&t=" + encodeURIComponent(t) : ""}`;
      }
      return `youtube://www.youtube.com${u.pathname}${u.search}`;
    } },
    { hosts: ["x.com", "twitter.com"], rule: (u, has) => {
      if (!has("twitter")) return undefined;
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts[1] === "status" && /^\d+$/.test(parts[2] ?? "")) return `twitter://status?id=${parts[2]}`;
      if (parts.length === 1 && /^\w{1,15}$/.test(parts[0]) && !["home", "explore", "search", "i"].includes(parts[0])) {
        return `twitter://user?screen_name=${parts[0]}`;
      }
      return "twitter://";
    } },
    { hosts: ["instagram.com"], rule: (u, has) => {
      if (!has("instagram")) return undefined;
      const parts = u.pathname.split("/").filter(Boolean);
      if (parts.length === 1 && /^[\w.]{1,30}$/.test(parts[0])) return `instagram://user?username=${parts[0]}`;
      // Posts, reels and IGTV: the code is the post's numeric ID in base 64; instagram://media?id= opens the post.
      // Instagram also writes them as /<user>/p/<code>/. A /share/ link ("Copy link") has no code in it, only a token its
      // site turns into a /p/ page by redirect; the generic form opens the app's home feed, so leave it (null).
      if (parts[0] === "share") return null;
      const at = ["p", "reel", "reels", "tv"].includes(parts[0]) ? 0 : ["p", "reel", "tv"].includes(parts[1]) ? 1 : -1;
      if (at >= 0 && /^[A-Za-z0-9_-]{6,40}$/.test(parts[at + 1] ?? "")) {
        const id = igMediaID(parts[at + 1]);
        if (id) return `instagram://media?id=${id}`;
      }
      return undefined;
    } },
    // Facebook ignores the path of fb://<host>/<path>; facewebmodal opens any Facebook page (Marketplace item, post) in the app.
    { hosts: ["facebook.com", "fb.com"], rule: (u, has) => {
      if (!has("fb")) return undefined;
      if (u.pathname === "/" && !u.search) return "fb://";
      return `fb://facewebmodal/f?href=${encodeURIComponent(u.href)}`;
    } },
    { hosts: ["reddit.com"], rule: (u, has) => (has("reddit") ? `reddit://${u.pathname}${u.search}` : undefined) },
    { hosts: ["spotify.com"], rule: (u, has) => {
      if (!has("spotify")) return undefined;
      const parts = u.pathname.split("/").filter(Boolean).filter((p) => !/^intl-/.test(p));
      if (["track", "album", "artist", "playlist", "show", "episode"].includes(parts[0]) && /^\w+$/.test(parts[1] ?? "")) {
        return `spotify:${parts[0]}:${parts[1]}`;
      }
      return "spotify://";
    } },
    { hosts: ["tiktok.com"], rule: (u, has) => {
      const m = u.pathname.match(/\/video\/(\d+)/);
      if (m && has("snssdk1233")) return `snssdk1233://aweme/detail/${m[1]}`;
      return undefined;
    } },
  ];

  // The scheme for the generic form: one named like the site (youtube for youtube.com), else the first without a dot
  // (com.googleusercontent.apps.… and other sign-in callbacks have dots), else none.
  const pick = (schemes, host) => {
    const labels = host.split(".");
    return schemes.find((s) => labels.includes(s)) ?? schemes.find((s) => /^[a-z][a-z0-9+-]*$/.test(s)) ?? null;
  };

  // The app a page belongs to and its link: {id, app, target}, or null.
  function match(href, map) {
    let u;
    try { u = new URL(href); } catch { return null; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname.toLowerCase();
    for (const [id, app] of Object.entries(map?.apps ?? {})) {
      const domains = app?.domains ?? [], schemes = app?.schemes ?? [];
      if (!schemes.length || !domains.some((d) => claims(String(d).toLowerCase(), host))) continue;
      const has = (s) => schemes.includes(s);
      const family = known.find((k) => k.hosts.some((h) => host === h || host.endsWith("." + h)));
      const special = family?.rule(u, has);
      if (special === null) return null;
      if (special) return { id, app, target: special };
      const s = pick(schemes, host);
      if (!s) continue;
      if (u.pathname === "/" && !u.search) return { id, app, target: `${s}://` };
      return { id, app, target: `${s}://${host}${u.pathname}${u.search}` };
    }
    return null;
  }

  const target = (href, map) => match(href, map)?.target ?? null;

  root.ifizboxLinkMatch = match;
  root.ifizboxLinkTarget = target;
})(globalThis);
