// B679: node --test worker/src/addmeta.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addMeta, addCard, topFields } from "./addmeta.js";

const html = readFileSync(new URL("../../web/app/index.html", import.meta.url), "utf8");
const page = () => new Response(html, { headers: { "content-type": "text/html" } });
const link = (src) => new URL(`https://ifizbox.com/add?url=${encodeURIComponent(src)}`);
const altstore = { name: "Fake <Source>", subtitle: "Apps & more", iconURL: "https://cdn.example.com/i.png", apps: [{ name: "Inner", iconURL: "https://evil.example.com/x.png" }] };
// routes: url -> Response factory; anything else 404
const fetcherOf = (routes) => { const calls = []; const f = async (url) => { calls.push(url); const r = routes[url]; return r ? r() : new Response("no", { status: 404 }); }; f.calls = calls; return f; };
const json = (o) => () => new Response(JSON.stringify(o));

test("AltStore source: name, description and icon on the card", async () => {
  const u = link("https://s1.example.com/a.json");
  const out = await (await addCard(page(), u, { fetcher: fetcherOf({ "https://s1.example.com/a.json": json(altstore) }) })).text();
  assert.match(out, /<meta property="og:title" content="Fake &lt;Source&gt;">/);
  assert.match(out, /<meta property="og:description" content="Apps &amp; more">/);
  assert.match(out, /<meta property="og:image" content="https:\/\/cdn\.example\.com\/i\.png">/);
});

test("no description: the default line", async () => {
  const m = await addMeta(link("https://s2.example.com/a.json"), { fetcher: fetcherOf({ "https://s2.example.com/a.json": json({ name: "N", apps: [] }) }) });
  assert.equal(m.title, "N");
  assert.equal(m.description, "Add this source in iFizBox.");
  assert.equal(m.image, null);
});

test("APT repo: Origin and CydiaIcon.png beside Release", async () => {
  const f = fetcherOf({
    "https://repo.example.com/": () => new Response("<html>index</html>"),
    "https://repo.example.com/Release": () => new Response("Origin: Cool Repo\nLabel: L\nArchitectures: iphoneos-arm\n"),
    "https://repo.example.com/CydiaIcon.png": () => new Response("png", { headers: { "content-type": "image/png" } }),
  });
  const m = await addMeta(link("https://repo.example.com/"), { fetcher: f });
  assert.equal(m.title, "Cool Repo");
  assert.equal(m.image, "https://repo.example.com/CydiaIcon.png");
});

test("APT repo without an icon keeps the normal image; Label stands in for Origin", async () => {
  const f = fetcherOf({ "https://r2.example.com/Release": () => new Response("Label: Only Label\nSuite: stable\n") });
  const m = await addMeta(link("https://r2.example.com"), { fetcher: f });
  assert.equal(m.title, "Only Label");
  assert.equal(m.image, null);
});

test("403: the link's host is the title, the page is the normal image", async () => {
  const u = link("https://www.fastsign.dev/source.json");
  const out = await (await addCard(page(), u, { fetcher: async () => new Response("no", { status: 403 }) })).text();
  assert.match(out, /<meta property="og:title" content="fastsign\.dev">/);
  assert.match(out, /Add this source in iFizBox\./);
  assert.match(out, /og:image:width/);
});

test("private hosts are never fetched; the card is titled with the host", async () => {
  const f = fetcherOf({});
  for (const h of ["http://127.0.0.1/a.json", "http://localhost/a.json", "http://10.0.0.1/a.json"]) {
    const u = link(h);
    const out = await (await addCard(page(), u, { fetcher: f })).text();
    assert.match(out, new RegExp(`<meta property="og:title" content="${new URL(h).hostname.replace(/\./g, "\\.")}">`));
  }
  assert.equal(f.calls.length, 0);
});

test("no url, or another path: the page is unchanged", async () => {
  const f = fetcherOf({});
  const a = new URL("https://ifizbox.com/add");
  assert.equal(await (await addCard(page(), a, { fetcher: f })).text(), html);
  const b = new URL("https://ifizbox.com/app?url=https%3A%2F%2Fx.example.com");
  assert.equal(await (await addCard(page(), b, { fetcher: f })).text(), html);
});

test("a big source is read only as far as the cap", async () => {
  let pulled = 0;
  const body = new ReadableStream({ pull(c) { pulled++; c.enqueue(new TextEncoder().encode(pulled === 1 ? '{"name":"Big","apps":[' : "x".repeat(65536))); } });
  const m = await addMeta(link("https://big.example.com/a.json"), { fetcher: async () => new Response(body) });
  assert.equal(m.title, "Big");
  assert.ok(pulled < 40);
});

test("topFields skips nested fields and stops at the object's end", () => {
  assert.deepEqual(topFields('{"apps":[{"name":"in"}],"name":"Top"}trailing'), { name: "Top" });
  assert.equal(topFields("<html>"), null);
  assert.equal(topFields("[1]"), null);
});
