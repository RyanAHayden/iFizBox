// F491: link previews for a shared app link, https://<site>/app?id=<bundle id>&source=<source URL>.
// iMessage, Discord and Slack read the page's og:/twitter: tags without running its script, so for /app the Worker
// looks the app up in the source's JSON (an AltStore source) and writes the app's name, icon and its source's name
// into index.html's tags. Anything that goes wrong (no source=, a private host, a slow or big or odd answer, the app
// not in it) leaves the normal card. Plain string edits, not HTMLRewriter: node.mjs (self-hosted) has none.
import { blockedHost } from "./ssrf.js";
import { NAME, DOMAIN } from "../../web/app/brand.js";

export const META_TIMEOUT_MS = 15000, META_TTL_MS = 5 * 60 * 1000, META_CACHE_MAX = 64;
const cache = new Map(); // source URL -> { at, json }

const httpUrl = (raw) => {
  try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u : null; } catch { return null; }
};
const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// B543: reads a source's JSON as a stream and keeps only the source's name and the one app with this bundle ID
// (`want`, lowercased), so a 28 MB source costs the memory of its biggest app. { name, app } (app null when it isn't
// there), or null when the body isn't a JSON object. An app object over APP_MAX_CHARS is skipped.
export const APP_MAX_CHARS = 2 * 1024 * 1024;
export async function scanSource(body, want) {
  const reader = body.getReader(), dec = new TextDecoder();
  let depth = 0, inStr = false, esc = false, cap = false, strBuf = "", strFrom = 0;
  let lastStr = null, key = null, sawColon = false, name = null, app = null, inApps = false, rec = null, recFrom = 0, root = false;
  const result = () => (root ? { name: name ?? "", app } : null);
  const parseStr = (raw) => { try { return JSON.parse(`"${raw}"`); } catch { return ""; } };
  for (;;) {
    const { done, value } = await reader.read();
    const chunk = done ? dec.decode() : dec.decode(value, { stream: true });
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === 92) esc = true;
        else if (c === 34) {
          inStr = false;
          if (cap) {
            const raw = strBuf + chunk.slice(strFrom, i);
            cap = false;
            if (sawColon) { if (key === "name" && name === null) name = parseStr(raw); } else lastStr = raw;
          }
        }
        continue;
      }
      if (c === 34) { inStr = true; strBuf = ""; strFrom = i + 1; cap = depth === 1; continue; }
      if (c === 58 && depth === 1) { key = lastStr; sawColon = true; continue; }
      if (c === 44 && depth === 1) { key = null; sawColon = false; lastStr = null; continue; }
      if (c === 123 || c === 91) {
        depth++;
        if (depth === 1) { if (c !== 123) return null; root = true; }
        else if (depth === 2 && c === 91 && key === "apps") inApps = true;
        else if (depth === 3 && inApps && c === 123) { rec = ""; recFrom = i; }
      } else if (c === 125 || c === 93) {
        if (depth === 3 && inApps && c === 125 && rec !== null) {
          const text = rec + chunk.slice(recFrom, i + 1);
          rec = null;
          if (text.length <= APP_MAX_CHARS && text.toLowerCase().includes(want)) {
            try { const o = JSON.parse(text); if (typeof o?.bundleIdentifier === "string" && o.bundleIdentifier.toLowerCase() === want) app = o; } catch { /* not this one */ }
          }
          if (app && name !== null) { reader.cancel().catch(() => {}); return result(); }
        }
        if (depth === 2 && c === 93) inApps = false;
        depth--;
        if (depth === 1) { key = null; sawColon = false; lastStr = null; }
        if (depth === 0) { reader.cancel().catch(() => {}); return result(); }
      }
    }
    if (inStr && cap) strBuf += chunk.slice(strFrom);
    strFrom = 0;
    if (rec !== null) { rec += chunk.slice(recFrom); recFrom = 0; if (rec.length > APP_MAX_CHARS) rec = ""; }
    if (done) return result();
  }
}

// { name, app } for `want` in the source at href, within META_TIMEOUT_MS; null when it can't be read.
async function readSource(href, want, fetcher) {
  const k = `${href}\n${want}`, hit = cache.get(k);
  if (hit && Date.now() - hit.at < (hit.found ? META_TTL_MS : 30000)) return hit.found; // a failed read is tried again after 30 s
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), META_TIMEOUT_MS);
  let found = null;
  try {
    const r = await fetcher(href, { headers: { Accept: "application/json", "User-Agent": `${NAME} link preview` }, redirect: "follow", signal: ctl.signal });
    if (r.ok && r.body) found = await scanSource(r.body, want);
  } catch { found = null; } finally { clearTimeout(timer); }
  if (cache.size >= META_CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(k, { at: Date.now(), found });
  return found;
}

// B545: the App Store's entry for a bundle ID, as a source app ({ name, localizedDescription, iconURL }), or null.
const lookupCache = new Map();
async function lookupApp(id, fetcher) {
  if (!/^[A-Za-z0-9.-]{1,155}$/.test(id)) return null;
  const k = id.toLowerCase(), hit = lookupCache.get(k);
  if (hit && Date.now() - hit.at < (hit.app ? META_TTL_MS : 30000)) return hit.app;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), META_TIMEOUT_MS);
  let app = null;
  try {
    const r = await fetcher(`https://itunes.apple.com/lookup?${new URLSearchParams({ bundleId: id, country: "us" })}`, { headers: { Accept: "application/json" }, signal: ctl.signal });
    if (r.ok) {
      const first = (JSON.parse(await r.text())?.results ?? []).find((x) => x && typeof x === "object" && typeof x.trackName === "string");
      if (first) app = { name: first.trackName, localizedDescription: first.description, iconURL: first.artworkUrl512 || first.artworkUrl100 };
    }
  } catch { app = null; } finally { clearTimeout(timer); }
  if (lookupCache.size >= META_CACHE_MAX) lookupCache.delete(lookupCache.keys().next().value);
  lookupCache.set(k, { at: Date.now(), app });
  return app;
}

// { title, description, image } for the app in the source, or null. `assets` (env.ASSETS) reads a source on the
// site's own domain (a Worker can't fetch its own zone); when the source can't be read or lacks the app, the App
// Store entry stands in, with the source's host as its name.
export async function appMeta(u, { fetcher = globalThis.fetch, assets = null } = {}) {
  const id = text(u.searchParams.get("id") ?? "", 200);
  const src = httpUrl(u.searchParams.get("source") ?? "");
  if (!id || !src || blockedHost(src.hostname)) return null;
  const read = assets && [DOMAIN, `www.${DOMAIN}`, u.hostname].includes(src.hostname) ? (href, init) => assets.fetch(new Request(href, init)) : fetcher;
  const found = await readSource(src.href, id.toLowerCase(), read);
  let app = found?.app, sourceName = text(found?.name, 100);
  let httpsOnly = false;
  if (!app) {
    // B678: a source that couldn't be read (not one that was read and lacks the app) falls back to the name and icon
    // the shared link carries, then to the App Store entry
    const own = found ? "" : text(u.searchParams.get("name") ?? "", 100);
    httpsOnly = !!own;
    app = own ? { name: own, iconURL: u.searchParams.get("icon") ?? "" } : await lookupApp(id, fetcher);
    if (!app) return null;
    sourceName = src.hostname.replace(/^www\./, "");
  }
  const name = text(app.name, 100) || id;
  const cut = (s) => (s.length > 140 ? s.slice(0, 140).replace(/\s+\S*$/, "") + "…" : s);
  const about = cut(text(app.subtitle, 400) || text(app.localizedDescription, 400));
  let icon = httpUrl(app.iconURL ?? "");
  if (httpsOnly && icon?.protocol !== "https:") icon = null; // a link's icon is https only
  const lead = sourceName ? `From ${sourceName} in ${NAME}.` : `In ${NAME}.`;
  return { title: sourceName && sourceName !== name ?`${name} · ${sourceName}` : name, description: about ? `${about} ${lead}` : lead, image: icon && !blockedHost(icon.hostname) ? icon.href : null };
}

const setContent = (html, attr, key, value) =>
  html.replace(new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`, "g"), (_, a, b) => a + esc(value) + b);

// index.html's tags rewritten for meta ({ title, description, image }) at pageUrl.
export function rewriteCard(html, meta, pageUrl) {
  let out = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(meta.title)}</title>`);
  out = setContent(out, "name", "description", meta.description);
  for (const p of ["og", "twitter"]) {
    const [attr, pre] = p === "og" ? ["property", "og:"] : ["name", "twitter:"];
    out = setContent(out, attr, `${pre}title`, meta.title);
    out = setContent(out, attr, `${pre}description`, meta.description);
  }
  out = setContent(out, "property", "og:url", pageUrl);
  // index.html has only twitter:card: add the others beside it (a no-op when they exist, setContent above set them)
  if (!/name="twitter:title"/.test(out)) {
    const more = [["twitter:title", meta.title], ["twitter:description", meta.description], ...(meta.image ? [["twitter:image", meta.image]] : [])]
      .map(([k, v]) => `\n  <meta name="${k}" content="${esc(v)}">`).join("");
    out = out.replace(/<meta\s+name="twitter:card"[^>]*>/, (m) => m + more);
  }
  if (meta.image) {
    out = setContent(out, "property", "og:image", meta.image);
    out = setContent(out, "name", "twitter:image", meta.image);
    out = setContent(out, "name", "twitter:card", "summary");
    // the generic card's size and alt text describe the other picture
    out = out.replace(/\s*<meta\s+property="og:image:(width|height|alt)"[^>]*>/g, "");
    out = out.replace(/\s*<meta\s+name="twitter:image:alt"[^>]*>/g, "");
  }
  return out;
}

// The page for /app requests: the site's response with the card rewritten, or the response itself.
export async function appCard(res, u, { fetcher, assets } = {}) {
  try {
    if (u.pathname !== "/app" || !res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return res;
    const meta = await appMeta(u, { fetcher, assets });
    if (!meta) return res;
    const headers = new Headers(res.headers);
    headers.delete("content-length"); headers.delete("etag");
    return new Response(rewriteCard(await res.clone().text(), meta, u.href), { status: res.status, headers });
  } catch { return res; }
}
