// F648a: the source directory (src/directory.js) against made-up sources and Node's SQLite with D1's API. The gate
// runs every worker/test*.mjs. No real source's name, address or data belongs here.
// SPDX-License-Identifier: GPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { directory, scheduled, readSource, isoDay, plainText, publicUrl, place, imageType, isDirectoryPath, DIRECTORY_CRON,
  REGISTRY_URL, SOURCE_MAX, ICON_MAX, APPS_MAX, RUN_REQUESTS, FAILS_MAX } from "./src/directory.js";
import { d1 } from "./src/d1-sqlite.js";
import { MIN_VOTES } from "./src/sourcevotes.js";
import { placeOf } from "../web/app/core/safe-sources.js";
import { PIRACY_HOSTS } from "../web/app/core/piracy-list.js";
import w from "./src/index.js";

const NOW = Date.parse("2030-06-15T12:00:00Z"), HOUR = 3600e3, DAY = 24 * HOUR;

// ---- dates, text, addresses
for (const [given, day] of [["2030-03-05", "2030-03-05"], ["2030-03-05T23:00:00-0800", "2030-03-05"], ["2030/3/5", "2030-03-05"],
  ["2030.03.05", "2030-03-05"], ["20300305", "2030-03-05"], ["25.03.2030", "2030-03-25"], ["3/25/2030", "2030-03-25"],
  ["5/3/2030", "2030-03-05"], ["5 March 2030", "2030-03-05"], ["March 5th, 2030", "2030-03-05"], ["Tue, 5 Mar 2030 10:00:00 GMT", "2030-03-05"],
  ["1898899200", "2030-03-05"], [1898899200000, "2030-03-05"], ["2030-02-31", ""], ["2031-01-01", ""], ["1970-01-01", ""],
  ["yesterday", ""], ["", ""], [null, ""]]) assert.equal(isoDay(given, NOW), day, String(given));
assert.equal(plainText("  <b>Tom\u202e</b>\n\u0000 & co "), "<b>Tom </b> & co", "text stays as written, one plain line");
assert.equal([...plainText("x".repeat(500))].length, 80);
const listedHost = PIRACY_HOSTS[0];
for (const bad of ["http://127.0.0.1/a.json", "http://10.1.2.3/a.json", "http://[::1]/a", "http://localhost/a", "http://2130706433/",
  "ftp://example.org/a", "https://u:p@example.org/a", "file:///etc/passwd"]) assert.equal(publicUrl(bad), null, bad);
for (const url of ["https://github.com/Some/Repo/releases/download/1/apps.json", "https://raw.githubusercontent.com/some/repo/HEAD/a.json",
  "https://some.github.io/repo/a.json", "https://some.github.io/a.json", "https://www.apps.example.org/a.json"]) assert.equal(place(url), placeOf(url), url);

// ---- one source's JSON
const app = (name, over = {}) => ({ name, bundleIdentifier: `test.${name.toLowerCase().replace(/\W/g, "")}`, developerName: "Dev", iconURL: `https://img.example.org/${name}.png`,
  versions: [{ version: "1", date: "2030-01-02", downloadURL: "https://dl.example.org/a.ipa" }], ...over });
let s = readSource({ name: "Made Up", apps: [app("Old", { versions: [{ version: "1", date: "1 Jan 2029", downloadURL: "x" }] }),
  app("New", { subtitle: "Does things", versions: [{ version: "2", date: "04.05.2030", downloadURL: "x" }, { version: "1", date: "2029-01-01", downloadURL: "x" }] }),
  app("New"), { name: "Nothing to download", bundleIdentifier: "test.none" }, null, "junk"] }, NOW);
assert.deepEqual(s.apps.map((a) => [a.n, a.d, a.t]), [["New", "Does things", "2030-05-04"], ["Old", "Dev", "2029-01-01"]]);
assert.deepEqual([s.count, s.upd, s.icon], [2, "2030-05-04", "https://img.example.org/New.png"]);
s = readSource({ apps: Array.from({ length: APPS_MAX + 15 }, (_, i) => app(`App ${i}`)) }, NOW);
assert.deepEqual([s.count, s.apps.length], [APPS_MAX + 15, APPS_MAX]);
for (const no of [null, [], { apps: "x" }, { apps: [] }, { name: "a page" }]) assert.equal(readSource(no, NOW), null);
assert.equal(imageType(new TextEncoder().encode("<svg onload=alert(1)>")), null);

// ---- the cron, the list and the icons
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const source = (name, apps = [app(`${name} App`)]) => JSON.stringify({ name, iconURL: `https://img.example.org/${name.replace(/\W/g, "")}.png`, apps });
const reviewed = (url, over = {}) => ({ url, mode: "classic", compliance: { reviewStatus: "public-metadata" }, ...over });
const web = new Map(Object.entries({
  [REGISTRY_URL]: JSON.stringify({ sources: [
    reviewed("https://one.example.org/apps.json"),
    reviewed("https://raw.githubusercontent.com/maker/two/main/apps.json"),
    reviewed("https://plain.example.org/pal.json", { mode: "pal" }),
    reviewed("https://unchecked.example.org/apps.json", { compliance: {} }),
    reviewed("https://community.example.org/apps.json", { community: true }),
    reviewed(`https://${listedHost}/apps.json`),
    reviewed("https://127.0.0.1/apps.json"),
    reviewed("https://warned.example.org/apps.json"),
    reviewed("https://huge.example.org/apps.json"),
    reviewed("https://moved.example.org/apps.json"),
    reviewed("https://inward.example.org/apps.json"),
  ] }),
  "https://api.github.com/search/repositories?q=topic:altstore-source&sort=stars&per_page=100": JSON.stringify({ items: [
    { full_name: "Found/Unchecked", stargazers_count: 7, created_at: "2030-02-01T00:00:00Z" },
    { full_name: "found/trusted", stargazers_count: 3, created_at: "2030-03-01T00:00:00Z" },
    { full_name: "maker/two", stargazers_count: 9 },
    { full_name: "../../etc", stargazers_count: 1 },
  ] }),
  "https://api.github.com/search/repositories?q=topic:sidestore-source&sort=stars&per_page=100": JSON.stringify({ items: [] }),
  "https://api.github.com/repos/maker/two": JSON.stringify({ stargazers_count: 41 }),
  "https://one.example.org/apps.json": source("One"),
  "https://raw.githubusercontent.com/maker/two/main/apps.json": source("Two <i>"),
  "https://unchecked.example.org/apps.json": source("Unchecked"),
  "https://community.example.org/apps.json": source("Community Premium Cracked"),
  "https://warned.example.org/apps.json": source("Warned"),
  "https://huge.example.org/apps.json": "x".repeat(SOURCE_MAX + 1),
  "https://moved.example.org/apps.json": { final: `https://${listedHost}/apps.json`, body: source("Moved") },
  "https://inward.example.org/apps.json": { final: "http://192.168.1.1/apps.json", body: source("Inward") },
  // the topic repos keep their source under the second name
  "https://raw.githubusercontent.com/Found/Unchecked/HEAD/source.json": source("Found Unchecked"),
  "https://raw.githubusercontent.com/found/trusted/HEAD/apps.json": source("Found Trusted"),
  "https://img.example.org/One.png": PNG,
  "https://img.example.org/One%20App.png": "<svg/>",
  "https://img.example.org/FoundUnchecked.png": PNG,
}));
const asked = [];
const fetcher = async (url) => {
  asked.push(url);
  const hit = web.get(url);
  if (hit === undefined) return new Response("no", { status: 404 });
  const r = new Response(hit.body ?? hit);
  if (hit.final) Object.defineProperty(r, "url", { value: hit.final });
  return r;
};
let lists = { warnings: [{ host: "warned.example.org" }], recommended: [], knownSafe: [] };
const env = { DIRECTORY: d1(), REVIEWS: d1(), ASSETS: { fetch: async () => new Response(JSON.stringify(lists)) } };
const run = async (at) => {
  const before = asked.length, r = await scheduled({ cron: DIRECTORY_CRON }, env, null, { fetcher, now: at });
  assert.ok(asked.length - before <= RUN_REQUESTS + 3, "a run stays within its requests");
  return r;
};
const get = async (path = "/api/directory.json", e = env) => directory(new Request(`https://ifizbox.example${path}`), e, null, { fetcher, cache: null });
const list = async (e = env) => (await get(undefined, e)).json();
const names = async () => (await list()).map((x) => x.name).sort();

assert.ok(isDirectoryPath("/api/directory.json") && isDirectoryPath("/api/directory/icon/ab") && !isDirectoryPath("/api/directory"));
assert.deepEqual(await (await get(undefined, {})).json(), [], "no binding: an empty list");
assert.deepEqual(await list(), [], "nothing collected yet");
assert.deepEqual(await scheduled({}, {}, null), { enabled: false });

await run(NOW);
await run(NOW + HOUR);
for (const never of [listedHost, "127.0.0.1", "192.168.1.1", "plain.example.org"]) assert.ok(!asked.some((u) => u.includes(never)), `never asked: ${never}`);
assert.ok(!asked.some((u) => u.includes("etc")), "a repo name that isn't one is skipped");
// listed: what the registry's person reviewed. Not: unreviewed, community collections, GitHub finds, piracy, warned,
// too big, moved away.
assert.deepEqual(await names(), ["One", "Two <i>"]);
let two = (await list()).find((x) => x.name === "Two <i>");
assert.deepEqual(Object.keys(two).sort(), ["apps", "count", "first", "icon", "name", "stars", "upd", "url", "via"]);
assert.deepEqual([two.url, two.first, two.upd, two.via, two.stars, two.count], ["https://raw.githubusercontent.com/maker/two/main/apps.json", "2030-06-15", "2030-01-02", "iOS-Hub", 41, 1]);
assert.deepEqual(Object.keys(two.apps[0]).sort(), ["b", "d", "i", "n", "t"]);

// icons: our own address for every one, fetched only for a listed source, raster only
const icons = (await list()).flatMap((x) => [x.icon, ...x.apps.map((a) => a.i)]);
for (const i of icons) assert.match(i, /^https:\/\/ifizbox\.example\/api\/directory\/icon\/[0-9a-f]{32}$/);
assert.ok(!JSON.stringify(await list()).includes("img.example.org"), "no icon host reaches a phone");
const one = (await list()).find((x) => x.name === "One");
let r = await get(new URL(one.icon).pathname);
assert.deepEqual([r.status, r.headers.get("Content-Type"), r.headers.get("X-Content-Type-Options")], [200, "image/png", "nosniff"]);
assert.match(r.headers.get("Cache-Control"), /max-age=86400/);
assert.equal((await get(new URL(one.apps[0].i).pathname)).status, 404, "an SVG is not passed on");
web.set("https://img.example.org/One.png", new Uint8Array(ICON_MAX + 1));
assert.equal((await get(new URL(one.icon).pathname)).status, 404, "nor an icon over the cap");
web.set("https://img.example.org/One.png", PNG);
const idOf = async (url) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url)))].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
const hidden = `/api/directory/icon/${await idOf("https://img.example.org/FoundUnchecked.png")}`;
assert.equal((await get(hidden)).status, 404, "no icon of an unreviewed source");
for (const bad of ["/api/directory/icon/..%2f", "/api/directory/icon/https://x.example.org", `/api/directory/icon/${"0".repeat(32)}`]) assert.equal((await get(bad)).status, 404, bad);

// a person approves a find; another gets enough Trust votes; a third is Recommended in lists.json
await env.DIRECTORY.prepare("UPDATE directory_sources SET approved = 1 WHERE key = ?").bind("gh:found/unchecked").run();
assert.deepEqual(await names(), ["Found Unchecked", "One", "Two <i>"]);
assert.equal((await get(hidden)).status, 200);
const find = (await list()).find((x) => x.name === "Found Unchecked");
assert.deepEqual([find.via, find.stars, find.first, find.url], ["GitHub", 7, "2030-02-01", "https://raw.githubusercontent.com/Found/Unchecked/HEAD/source.json"]);
await env.REVIEWS.prepare("CREATE TABLE source_votes (source TEXT, device TEXT, trust INTEGER)").run();
const vote = (i, trust) => env.REVIEWS.prepare("INSERT INTO source_votes VALUES (?, ?, ?)").bind("gh:found/trusted", `d${i}`, trust).run();
for (let i = 0; i < MIN_VOTES - 1; i++) await vote(i, 1);
assert.ok(!(await names()).includes("Found Trusted"), "too few votes");
await vote(MIN_VOTES, 0);
assert.ok((await names()).includes("Found Trusted"));
for (let i = 20; i < 30; i++) await vote(i, 0);
assert.ok(!(await names()).includes("Found Trusted"), "enough votes, but not enough Trust");
lists = { ...lists, recommended: [{ kind: "source", url: "https://unchecked.example.org/x.json" }] };
assert.ok((await names()).includes("Unchecked"));

// refused by a person, or warned about since it was read: gone at once, icons too
await env.DIRECTORY.prepare("UPDATE directory_sources SET approved = -1 WHERE url = ?").bind("https://one.example.org/apps.json").run();
assert.ok(!(await names()).includes("One"));
assert.equal((await get(new URL(one.icon).pathname)).status, 404);
lists = { ...lists, warnings: [...lists.warnings, { host: "raw.githubusercontent.com" }] };
assert.ok(!(await names()).includes("Two <i>"));
lists = { ...lists, warnings: [{ host: "example.org" }] };
assert.ok(!(await names()).includes("Unchecked"), "a warned host's subdomains too");
lists = { warnings: [], recommended: [], knownSafe: [] };
// a refusal follows the source to a new address at the same place
await env.DIRECTORY.prepare("INSERT INTO directory_sources (key, url, place, via, approved, first) VALUES ('old', 'https://unchecked.example.org/old.json', 'unchecked.example.org', 'iOS-Hub', -1, '2030-01-01')").run();
await env.DIRECTORY.prepare("UPDATE directory_sources SET approved = 1 WHERE url = 'https://unchecked.example.org/apps.json'").run();
assert.ok(!(await names()).includes("Unchecked"));
await env.DIRECTORY.prepare("DELETE FROM directory_sources WHERE key = 'old'").run();
assert.ok((await names()).includes("Unchecked"));
// the registry taking over an approved find keeps the approval
{
  const e = { DIRECTORY: d1() }, at = NOW + 50 * DAY;
  await scheduled({}, { DIRECTORY: e.DIRECTORY }, null, { fetcher: async () => new Response("no", { status: 404 }), now: at - 2 * DAY });
  await e.DIRECTORY.prepare("INSERT INTO directory_sources (key, url, place, via, approved, first) VALUES ('gh:a/b', 'https://raw.githubusercontent.com/a/b/HEAD/apps.json', 'gh:a/b', 'GitHub', 1, '2030-01-01')").run();
  const registry = JSON.stringify({ sources: [reviewed("https://a.github.io/b/apps.json", { community: true })] });
  await scheduled({}, e, null, { fetcher: async (u) => (u === REGISTRY_URL ? new Response(registry) : new Response("no", { status: 404 })), now: at });
  assert.deepEqual((await e.DIRECTORY.prepare("SELECT via, approved FROM directory_sources").all()).results, [{ via: "iOS-Hub", approved: 1 }]);
}

// a source that stops answering keeps its last list, until it has failed FAILS_MAX times
web.delete("https://raw.githubusercontent.com/maker/two/main/apps.json");
for (let i = 1; i < FAILS_MAX; i++) await run(NOW + i * 7 * HOUR);
assert.ok((await names()).includes("Two <i>"));
await run(NOW + FAILS_MAX * 7 * HOUR);
assert.ok(!(await names()).includes("Two <i>"));

// gone from the registry: no longer counts as reviewed
web.set(REGISTRY_URL, JSON.stringify({ sources: [reviewed("https://unchecked.example.org/apps.json")] }));
await env.DIRECTORY.prepare("UPDATE directory_sources SET approved = 0").run();
await run(NOW + 30 * DAY);
assert.deepEqual(await names(), ["Unchecked"]);

// many sources: a run reads a few, the next ones go on
const many = { DIRECTORY: d1() };
web.set(REGISTRY_URL, JSON.stringify({ sources: Array.from({ length: 25 }, (_, i) => reviewed(`https://m${i}.example.org/apps.json`)) }));
for (let i = 0; i < 25; i++) web.set(`https://m${i}.example.org/apps.json`, source(`M${i}`));
const read = [];
for (let i = 0; i < 4; i++) read.push((await scheduled({}, many, null, { fetcher, now: NOW + i * HOUR })).sources);
assert.ok(read[0] < 25 && (await list(many)).length === 25, String(read));

// the Worker: its own trigger and route, on every config that fills it
assert.deepEqual(await (await w.fetch(new Request("https://ifizbox.example/api/directory.json"), {})).json(), []);
assert.deepEqual(await (await w.fetch(new Request("https://ifizbox.example/api/directory.json"), { DIRECTORY: d1() })).json(), []);
await w.scheduled({ cron: DIRECTORY_CRON }, {}, {});
for (const file of ["wrangler.toml", "wrangler.ifizbox.toml", "wrangler.preview.toml"]) {
  const toml = readFileSync(new URL(file, import.meta.url), "utf8");
  assert.ok(toml.includes('binding = "DIRECTORY"'), file);
  if (file !== "wrangler.preview.toml") assert.ok(toml.includes(`"${DIRECTORY_CRON}"`), file);
}
console.log("directory: ok");
