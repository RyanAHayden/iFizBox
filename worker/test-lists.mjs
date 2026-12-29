// F645: GET /api/lists.json: web/app/lists.json as main has it, else the deployed copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "./src/index.js";
import { liveFile, LIST_MAX } from "./src/lists.js";
import { FILE_MAX, LISTS_PATH, parseLists } from "../web/app/core/livelists.js";
import { DOMAIN, GITHUB_REPO } from "../web/app/brand.js";

assert.equal(LIST_MAX, FILE_MAX);
const deployed = readFileSync(new URL("../web/app/lists.json", import.meta.url), "utf8");
assert.ok(deployed.length < LIST_MAX / 2, "room to grow under the cap");
const fromMain = JSON.stringify({ ...JSON.parse(deployed), updated: "2099-01-01" });
const assets = [];
const ASSETS = { fetch: async (req) => { assets.push(new URL(req.url).pathname); return new Response(deployed); } };
const seen = [];
const gh = (answer) => async (url) => { seen.push(url); return answer(); };
const get = async (env, method = "GET") => worker.fetch(new Request(`https://${DOMAIN}${LISTS_PATH}`, { method }), env, {});

let r = await get({ ASSETS, FETCH: gh(() => new Response(fromMain)) });
assert.equal(r.status, 200);
assert.equal(await r.text(), fromMain);
assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
assert.equal(r.headers.get("cache-control"), "public, max-age=300");
assert.equal(r.headers.get("access-control-allow-origin"), "*");
assert.equal(seen.pop(), `https://raw.githubusercontent.com/${GITHUB_REPO}/main/web/app/lists.json`);
assert.deepEqual(assets, []);
await get({ ASSETS, IFIZBOX_REPO: "me/fork", FETCH: gh(() => new Response(fromMain)) });
assert.match(seen.pop(), /\/me\/fork\/main\//);

// GitHub down, an error page, not JSON, not an object, too big: the deployed copy
const bad = [() => { throw new Error("GitHub is down"); }, () => new Response("no", { status: 404 }), () => new Response("no", { status: 503 }),
  () => new Response("<!doctype html>"), () => new Response("[]"), () => new Response("{}"),
  () => new Response('{"v":1,"recommended":[],"directory":[]}'),() => new Response(JSON.stringify({ pad: "x".repeat(LIST_MAX) }))];
for (const answer of bad) {
  r = await get({ ASSETS, FETCH: gh(answer) });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), deployed);
  assert.equal(r.headers.get("x-deployed-copy"), "1");
}
assert.ok(parseLists(deployed));
// too slow: given up on
const req = new Request(`https://${DOMAIN}${LISTS_PATH}`);
r = await liveFile(req, new URL(req.url), { ASSETS }, "lists.json", {
  repo: GITHUB_REPO, wait: 5, fetcher: (url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted")))),
});
assert.equal(await r.text(), deployed);

r = await get({ ASSETS, FETCH: gh(() => new Response(fromMain)) }, "HEAD");
assert.equal(r.status, 200);
assert.equal(await r.text(), "");
assert.equal((await get({ ASSETS }, "POST")).status, 404);
assert.equal((await get({ FETCH: gh(() => new Response("no", { status: 404 })) })).status, 404);
console.log("worker lists: ok");
