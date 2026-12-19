// F491: node --test worker/src/appmeta.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appMeta, appCard, rewriteCard } from "./appmeta.js";

const html = readFileSync(new URL("../../web/app/index.html", import.meta.url), "utf8");
const source = { name: "Fake Source", apps: [{ bundleIdentifier: "com.x.App", name: "Cool <App>", subtitle: "Does \"things\"", iconURL: "https://cdn.example.com/i.png" }] };
const fetcherOf = (body, status = 200) => { const calls = []; const f = async (url) => { calls.push(url); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status }); }; f.calls = calls; return f; };
const link = (id, src) => new URL(`https://ifizbox.com/app?id=${id}&source=${encodeURIComponent(src)}`);
const page = (u) => new Response(html, { headers: { "content-type": "text/html" } });

test("rewrites the card with the app's name, icon and source", async () => {
  const u = link("com.x.App", "https://src.example.com/a.json");
  const out = await (await appCard(page(u), u, { fetcher: fetcherOf(source) })).text();
  assert.match(out, /<meta property="og:title" content="Cool &lt;App&gt; · Fake Source">/);
  assert.match(out, /<meta property="og:image" content="https:\/\/cdn\.example\.com\/i\.png">/);
  assert.match(out, /Does &quot;things&quot; From Fake Source in iFizBox\./);
  assert.match(out, /<meta property="og:url" content="https:\/\/ifizbox\.com\/app\?id=/);
  assert.doesNotMatch(out, /og:image:width/);
  assert.match(out, /<meta name="twitter:image" content="https:\/\/cdn\.example\.com\/i\.png">/);
  assert.match(out, /<meta name="twitter:title" content="Cool &lt;App&gt; · Fake Source">/);
});

test("falls back to the normal page", async () => {
  const cases = [
    ["app not in the source", link("com.other", "https://s2.example.com/a.json"), fetcherOf(source)],
    ["source unreadable", link("com.x.App", "https://s3.example.com/a.json"), fetcherOf("nope", 500)],
    ["not JSON", link("com.x.App", "https://s4.example.com/a.json"), fetcherOf("<html>")],
    ["no source", new URL("https://ifizbox.com/app?id=com.x.App"), fetcherOf(source)],
  ];
  for (const [name, u, f] of cases) {
    const res = await appCard(page(u), u, { fetcher: f });
    assert.equal(await res.text(), html, name);
  }
});

test("private source hosts are never fetched", async () => {
  const f = fetcherOf(source);
  for (const h of ["http://127.0.0.1/a.json", "http://localhost/a.json", "http://10.0.0.1/a.json"]) assert.equal(await appMeta(link("com.x.App", h), { fetcher: f }), null);
  assert.equal(f.calls.length, 0);
});

test("B543: one app is found in a source far over 8 MB, strings with braces and quotes included", async () => {
  const filler = (n) => Array.from({ length: n }, (_, i) => ({ bundleIdentifier: `com.fill.a${i}`, name: `F}{ \\"${i}`, localizedDescription: "x".repeat(2000) }));
  const big = { name: "Big \"Source\"", apps: [...filler(3000), { bundleIdentifier: "com.X.App", name: "Wanted", subtitle: "s{", iconURL: "https://cdn.example.com/w.png" }, ...filler(3000)] };
  const body = JSON.stringify(big);
  assert.ok(body.length > 9 * 1024 * 1024);
  // delivered in odd-sized chunks, so tokens and escapes straddle chunk ends
  const chunked = new Response(new ReadableStream({ start(c) { const b = new TextEncoder().encode(body); for (let i = 0; i < b.length; i += 7919) c.enqueue(b.slice(i, i + 7919)); c.close(); } }));
  const m = await appMeta(link("com.x.app", "https://big.example.com/a.json"), { fetcher: async () => chunked });
  assert.equal(m.title, "Wanted · Big \"Source\"");
  assert.equal(m.image, "https://cdn.example.com/w.png");
});

test("B543: source name after the apps, and an app missing from a big source", async () => {
  const s = JSON.stringify({ apps: [{ bundleIdentifier: "com.a", name: "A" }, { bundleIdentifier: "com.x.App", name: "Cool" }], name: "Late" });
  assert.equal((await appMeta(link("com.x.App", "https://late.example.com/a.json"), { fetcher: fetcherOf(s) })).title, "Cool · Late");
  assert.equal(await appMeta(link("com.zzz", "https://late.example.com/a.json"), { fetcher: fetcherOf(s) }), null);
});

const itunes = { results: [{ trackName: "YouTube", description: "Watch videos", artworkUrl512: "https://is1.example.com/yt.png" }] };
const routed = (src, lookup) => { const calls = []; const f = async (url) => { calls.push(String(url)); return String(url).includes("itunes.apple.com") ? new Response(JSON.stringify(lookup), { status: 200 }) : src(); }; f.calls = calls; return f; };

test("B545: a 403 source falls back to the App Store entry, source named by its host", async () => {
  const f = routed(() => new Response("no", { status: 403 }), itunes);
  const m = await appMeta(link("com.google.ios.youtube", "https://fastsign.dev/repo.json"), { fetcher: f });
  assert.equal(m.title, "YouTube · fastsign.dev");
  assert.equal(m.image, "https://is1.example.com/yt.png");
  assert.match(m.description, /Watch videos From fastsign\.dev in iFizBox\./);
  assert.ok(f.calls.some((c) => c.includes("bundleId=com.google.ios.youtube")));
});

test("B545: an app missing from a readable source also falls back; no lookup hit gives the generic card", async () => {
  const f = routed(() => new Response(JSON.stringify(source)), itunes);
  assert.equal((await appMeta(link("com.not.in.src", "https://miss.example.com/a.json"), { fetcher: f })).title, "YouTube · miss.example.com");
  const none = routed(() => new Response("no", { status: 403 }), { results: [] });
  assert.equal(await appMeta(link("com.nothing.here", "https://none.example.com/a.json"), { fetcher: none }), null);
});

test("B545: a source on the site's own domain is read through ASSETS, not fetch", async () => {
  const f = async () => { throw new Error("same-zone fetch"); };
  const seen = [];
  const assets = { fetch: async (req) => { seen.push(req.url); return new Response(JSON.stringify(source)); } };
  const m = await appMeta(link("com.x.App", "https://ifizbox.com/source.json"), { fetcher: f, assets });
  assert.equal(m.title, "Cool <App> · Fake Source");
  assert.deepEqual(seen, ["https://ifizbox.com/source.json"]);
});

test("the answer is cached", async () => {
  const f = fetcherOf(source), u = link("com.x.App", "https://cache.example.com/a.json");
  await appMeta(u, { fetcher: f }); await appMeta(u, { fetcher: f });
  assert.equal(f.calls.length, 1);
});

test("other paths and non-HTML are left alone", async () => {
  const u = new URL("https://ifizbox.com/add?id=com.x.App&source=https%3A%2F%2Fs5.example.com%2Fa.json");
  const res = page(u);
  assert.equal(await appCard(res, u, { fetcher: fetcherOf(source) }), res);
  assert.equal(rewriteCard("<title>x</title>", { title: "T", description: "D", image: null }, "u"), "<title>T</title>");
});

// B678: a 403 source and an app the App Store doesn't list: the link's own &name= and &icon= make the card.
const noStore = { results: [] };
const linkWith = (id, src, extra) => new URL(`https://ifizbox.com/app?id=${id}&source=${encodeURIComponent(src)}${extra}`);
const forbidden = () => new Response("no", { status: 403 });

test("B678: a 403 source and no App Store entry: the link's name and icon make the card", async () => {
  const f = routed(forbidden, noStore);
  const u = linkWith("app.bannrs.ios", "https://fastsign.dev/repo.json", `&name=${encodeURIComponent("Bannrs <Mod>")}&icon=${encodeURIComponent("https://cdn.example.com/b.png")}`);
  const m = await appMeta(u, { fetcher: f });
  assert.equal(m.title, "Bannrs <Mod> · fastsign.dev");
  assert.equal(m.image, "https://cdn.example.com/b.png");
  assert.equal(f.calls.some((c) => c.includes("itunes.apple.com")), false, "link values come before the App Store lookup");
});

test("B678: the link's name is capped, a bad icon URL is dropped, a name alone still works", async () => {
  const f = routed(forbidden, noStore);
  const long = "N".repeat(150);
  assert.equal((await appMeta(linkWith("com.cap.a", "https://fs1.example.com/r.json", `&name=${long}`), { fetcher: f })).title, `${"N".repeat(100)} · fs1.example.com`);
  for (const bad of ["http://cdn.example.com/i.png", "https://127.0.0.1/i.png", "https://localhost/i.png", "javascript:alert(1)", "https://u:p@cdn.example.com/i.png"]) {
    const m = await appMeta(linkWith("com.bad.icon", "https://fs2.example.com/r.json", `&name=X&icon=${encodeURIComponent(bad)}`), { fetcher: f });
    assert.equal(m.title, "X · fs2.example.com");
    assert.equal(m.image, null, bad);
  }
});

test("B678: a readable source wins over the link's values; a source that lacks the app keeps the App Store fallback", async () => {
  const ok = routed(() => new Response(JSON.stringify(source)), itunes);
  const m = await appMeta(linkWith("com.x.App", "https://fs3.example.com/r.json", `&name=Other&icon=${encodeURIComponent("https://cdn.example.com/o.png")}`), { fetcher: ok });
  assert.equal(m.title, "Cool <App> · Fake Source");
  assert.equal(m.image, "https://cdn.example.com/i.png");
  const miss = await appMeta(linkWith("com.not.listed", "https://fs4.example.com/r.json", "&name=Other"), { fetcher: ok });
  assert.equal(miss.title, "YouTube · fs4.example.com");
});
