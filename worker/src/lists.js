// F645: the curated lists' files, from main: a merge is enough to change what every app and the website offers, with
// no release and no site deploy. GET /api/lists.json (web/app/core/livelists.js reads it) is web/app/lists.json as
// GitHub has it on main, kept 5 minutes; the deployed copy (ASSETS) when GitHub fails or its file is no good.
// F645a: the default source lists the same way, at their own paths (/app-sources.json, /tweak-sources.json).
//
// SPDX-License-Identifier: GPL-3.0-or-later
import { NAME } from "../../web/app/brand.js";

// livelists.js's cap (test-lists.mjs holds them equal); that module is a page's and starts its own check on import.
export const LIST_MAX = 64 * 1024;
const TTL_S = 300;
const WAIT_MS = 5000;
const HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${TTL_S}`, "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*" };

// lists.json as the app would take it (livelists.js parseLists): this version, something recommended.
const isLists = (v) => v?.v === 1 && Array.isArray(v.recommended) && v.recommended.length > 0 && Array.isArray(v.directory);
// F645a: app-sources.json and tweak-sources.json (core/sources.js): a list with something in it.
export const isSourceList = (v) => Array.isArray(v) && v.length > 0;
// Says the answer is the deployed copy, which may lag main: the app takes it only when it is dated later.
const DEPLOYED = { "X-Deployed-Copy": "1", "Access-Control-Expose-Headers": "X-Deployed-Copy" };

// file: its name in web/app/. check(parsed JSON): whether main's file is good to serve. repo: "<owner>/<name>".
export async function liveFile(req, u, env, file, { repo, fetcher = fetch, check = isLists, max = LIST_MAX, wait = WAIT_MS } = {}) {
  const none = () => new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  if (!["GET", "HEAD"].includes(req.method)) return none();
  const name = /^[\w.-]+\/[\w.-]+$/.test(env.IFIZBOX_REPO ?? "") ? env.IFIZBOX_REPO : repo;
  let body = null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), wait);
  try {
    const r = await fetcher(`https://raw.githubusercontent.com/${name}/main/web/app/${file}`, {
      headers: { "User-Agent": `${NAME} lists` }, signal: ctl.signal, cf: { cacheTtl: TTL_S, cacheEverything: true },
    });
    if (r.ok) {
      const text = await r.text();
      if (text.length <= max && check(JSON.parse(text))) body = text;
    } else {
      r.body?.cancel?.();
    }
  } catch { /* GitHub down, slow or not JSON: the deployed copy */ } finally { clearTimeout(timer); }
  const fromMain = body !== null;
  if (!fromMain && env.ASSETS) {
    try {
      const r = await env.ASSETS.fetch(new Request(`${u.origin}/${file}`));
      if (r.ok) body = await r.text();
    } catch { /* none */ }
  }
  if (body === null) return none();
  return new Response(req.method === "HEAD" ? null : body, { headers: fromMain ? HEADERS : { ...HEADERS, ...DEPLOYED } });
}
