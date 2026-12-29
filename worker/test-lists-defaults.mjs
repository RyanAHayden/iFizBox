// F645a: GET /app-sources.json and /tweak-sources.json: web/app/'s file as main has it, else the deployed copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "./src/index.js";
import { APP_SOURCES_FILE, TWEAK_SOURCES_FILE, appSourcesFrom, tweakSourcesFrom } from "../web/app/core/sources.js";
import { DOMAIN, GITHUB_REPO } from "../web/app/brand.js";

for (const [file, from] of [[APP_SOURCES_FILE, appSourcesFrom], [TWEAK_SOURCES_FILE, tweakSourcesFrom]]) {
  const deployed = readFileSync(new URL(`../web/app/${file}`, import.meta.url), "utf8");
  assert.ok(from(JSON.parse(deployed)).length > 0);
  const fromMain = JSON.stringify([...JSON.parse(deployed), "https://new.example/source.json"]);
  const assets = [];
  const ASSETS = { fetch: async (req) => { assets.push(new URL(req.url).pathname); return new Response(deployed); } };
  const seen = [];
  const gh = (answer) => async (url) => { seen.push(url); return answer(); };
  const get = async (env, method = "GET") => worker.fetch(new Request(`https://${DOMAIN}/${file}`, { method }), env, {});

  // from main
  let r = await get({ ASSETS, FETCH: gh(() => new Response(fromMain)) });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), fromMain);
  assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "public, max-age=300");
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.equal(r.headers.get("x-deployed-copy"), null);
  assert.equal(seen.pop(), `https://raw.githubusercontent.com/${GITHUB_REPO}/main/web/app/${file}`);
  assert.deepEqual(assets, []);

  // GitHub down, an error page, not JSON, not a list, an empty one, too big: the deployed copy
  const bad = [() => { throw new Error("GitHub is down"); }, () => new Response("no", { status: 404 }), () => new Response("no", { status: 503 }),
    () => new Response("<!doctype html>"), () => new Response("{}"), () => new Response('"a"'), () => new Response("[]"),
    () => new Response(JSON.stringify(["x".repeat(64 * 1024)]))];
  for (const answer of bad) {
    r = await get({ ASSETS, FETCH: gh(answer) });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), deployed);
    assert.equal(assets.pop(), `/${file}`);
  }

  r = await get({ ASSETS, FETCH: gh(() => new Response(fromMain)) }, "HEAD");
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "");
}
console.log("worker default source lists: ok");
