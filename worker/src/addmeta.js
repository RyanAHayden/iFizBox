// B679: link previews for a shared Add Source link, https://<site>/add?url=<source URL>. Like appmeta.js's /app card:
// the Worker reads the source's top-level fields (an AltStore source's name, description and iconURL, or an APT
// repo's Release Origin/Label and the CydiaIcon.png beside it) and writes them into index.html's tags. When the
// source can't be read (a 403 to Workers, a private host) the card is titled with the link's host and keeps the
// normal image. The page itself is untouched in what it does: only the tags change.
import { blockedHost } from "./ssrf.js";
import { NAME, DOMAIN } from "../../web/app/brand.js";
import { rewriteCard } from "./appmeta.js";

export const ADD_TIMEOUT_MS = 15000, ADD_TTL_MS = 5 * 60 * 1000, ADD_CACHE_MAX = 64, ADD_READ_MAX = 1024 * 1024;
const cache = new Map(); // source URL -> { at, meta }

const httpUrl = (raw) => {
  try { const u = new URL(raw); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u : null; } catch { return null; }
};
const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// Reads at most ADD_READ_MAX chars of a body, as a string.
async function readHead(body) {
  const reader = body.getReader(), dec = new TextDecoder();
  let out = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      out += done ? dec.decode() : dec.decode(value, { stream: true });
      if (done || out.length >= ADD_READ_MAX) break;
    }
  } finally { reader.cancel().catch(() => {}); }
  return out.slice(0, ADD_READ_MAX);
}

// The depth-1 string fields of a JSON object's text (name, description, subtitle, iconURL), skipping nested values;
// null when the text isn't an object. Stops reading at the end of the object, so a truncated big file still gives
// the fields that came before the cut.
export function topFields(src) {
  const want = new Set(["name", "description", "subtitle", "iconURL"]), out = {};
  let depth = 0, i = 0, key = null, expectKey = false, started = false;
  const str = () => { // at the opening quote: the decoded string and the index after it, or null when cut off
    let j = i + 1;
    while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
    if (j >= src.length) return null;
    let v = ""; try { v = JSON.parse(src.slice(i, j + 1)); } catch { v = ""; }
    i = j + 1; return v;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '"') {
      const v = str(); if (v === null) break;
      if (depth === 1) {
        if (expectKey) { key = v; expectKey = false; } else if (key && want.has(key) && !(key in out)) out[key] = v;
      }
      continue;
    }
    if (c === "{" || c === "[") { if (!started) { if (c !== "{") return null; started = true; expectKey = true; } depth++; }
    else if (c === "}" || c === "]") { depth--; if (depth === 0) break; }
    else if (c === "," && depth === 1) { expectKey = true; key = null; }
    else if (!started && !/\s/.test(c)) return null;
    i++;
  }
  return started ? out : null;
}

const parseRelease = (s) => {
  const f = {};
  for (const line of s.split("\n")) { const m = /^(Origin|Label|Description):\s*(.*)$/.exec(line); if (m && !(m[1] in f)) f[m[1]] = m[2]; }
  return f;
};

async function get(href, fetcher, accept) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ADD_TIMEOUT_MS);
  try {
    const r = await fetcher(href, { headers: { Accept: accept, "User-Agent": `${NAME} link preview` }, redirect: "follow", signal: ctl.signal });
    return r.ok && r.body ? await readHead(r.body) : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

async function hasIcon(href, fetcher) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ADD_TIMEOUT_MS);
  try {
    const r = await fetcher(href, { headers: { "User-Agent": `${NAME} link preview` }, redirect: "follow", signal: ctl.signal });
    const ok = r.ok && (r.headers.get("content-type") ?? "").startsWith("image/");
    r.body?.cancel().catch(() => {});
    return ok;
  } catch { return false; } finally { clearTimeout(timer); }
}

// { name, description, icon } read from the source at src (a URL), or null when it can't be read.
async function readAddSource(src, fetcher) {
  const head = await get(src.href, fetcher, "application/json");
  const j = head ? topFields(head) : null;
  if (j) return { name: text(j.name, 100), description: text(j.subtitle, 400) || text(j.description, 400), icon: httpUrl(j.iconURL ?? "")?.href ?? "" };
  // an APT repo: Release (and the icon) beside the URL; a repo URL ends in a folder, or is a flat repo's folder
  const base = new URL(src.href.endsWith("/") ? src.href : src.href.replace(/[^/]*$/, ""));
  const rel = await get(new URL("Release", base).href, fetcher, "text/plain");
  if (!rel || !/^(Origin|Label|Suite|Codename|Architectures):/m.test(rel)) return null;
  const f = parseRelease(rel), iconHref = new URL("CydiaIcon.png", base).href;
  return { name: text(f.Origin, 100) || text(f.Label, 100), description: text(f.Description, 400), icon: (await hasIcon(iconHref, fetcher)) ? iconHref : "" };
}

// { title, description, image } for an /add?url= link, or null when there is no usable url=.
export async function addMeta(u, { fetcher = globalThis.fetch, assets = null } = {}) {
  const src = httpUrl(u.searchParams.get("url") ?? "");
  if (!src) return null;
  const host = src.hostname.replace(/^www\./, ""), k = src.href, hit = cache.get(k);
  let found;
  if (blockedHost(src.hostname)) found = null; // never fetched: the card is titled with the host
  else if (hit && Date.now() - hit.at < (hit.found ? ADD_TTL_MS : 30000)) found = hit.found;
  else {
    const own = assets && [DOMAIN, `www.${DOMAIN}`, u.hostname].includes(src.hostname);
    try { found = await readAddSource(src, own ? (href, init) => assets.fetch(new Request(href, init)) : fetcher); } catch { found = null; }
    if (cache.size >= ADD_CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(k, { at: Date.now(), found });
  }
  const name = text(found?.name, 100) || host, about = text(found?.description, 140);
  const icon = found?.icon ? httpUrl(found.icon) : null;
  return {
    title: name,
    description: about || `Add this source in ${NAME}.`,
    image: icon && !blockedHost(icon.hostname) ? icon.href : null,
  };
}

// The page for /add requests: the site's response with the card rewritten, or the response itself.
export async function addCard(res, u, { fetcher, assets } = {}) {
  try {
    if (u.pathname !== "/add" || !res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return res;
    const meta = await addMeta(u, { fetcher, assets });
    if (!meta) return res;
    const headers = new Headers(res.headers);
    headers.delete("content-length"); headers.delete("etag");
    return new Response(rewriteCard(await res.clone().text(), meta, u.href), { status: res.status, headers });
  } catch { return res; }
}
