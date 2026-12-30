// F660: a source that did not change is not downloaded or parsed again: `contentAt` (core/sources.js, core/altstore.js)
// moves only with the content, the catalog goes by it, and the app asks conditionally (backend-native.js text()).
// Made-up sources. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB, fakeNative, memStorage } from "./fakes.test-helper.js";

const idb = fakeIndexedDB();
globalThis.indexedDB = idb;
globalThis.localStorage = memStorage();
globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => "" });

const { catalog } = await import("./catalog.js");
const { getBackend, getParser } = await import("./backend.js");
const { refreshSource } = await import("./core/sources.js");
const { refreshAltSource, takeRefreshedText } = await import("./core/altstore.js");
const { openIndexCache } = await import("./core/cache.js");
const { createNativeBackend } = await import("./backend-native.js");

const APT = "https://repo.made-up.test/";
const FLAT = "https://flat.made-up.test/";
const ALT = "https://alt.made-up.test/apps.json";

const served = { release: "", version: "1.0", app: "1.0" };
const release = (v) => `Origin: Made Up\nDate: Sat, 16 Nov 2026 10:00:00 UTC\nDescription: ${v}\n`;
const packages = () => `Package: com.x.tweak\nVersion: ${served.version}\nArchitecture: iphoneos-arm64\nName: Tweak\n`;
const json = () => JSON.stringify({ name: "Alt", apps: [{ name: "App", bundleIdentifier: "com.x.app", developerName: "D",
  versions: [{ version: served.app, date: "2026-01-01", size: 1000, downloadURL: "https://alt.made-up.test/a.ipa" }] }] });

const fetched = [], parsed = [];
let list = [];
let failing = null; // a URL whose packages() fails
const backend = getBackend();
backend.sources = async () => list;
backend.packages = async (dir) => {
  fetched.push(`packages ${dir}`);
  if (dir === failing) throw new Error("no network");
  return { text: packages() };
};
backend.text = async (url) => {
  if (url === ALT) { fetched.push(`text ${url}`); return json(); }
  if (url === `${APT}Release`) return served.release;
  throw Object.assign(new Error("not found"), { code: "not_found" });
};
const parser = getParser();
const realCatalog = parser.catalog;
parser.catalog = (op, args, input) => {
  if (op === "load" || op === "loadAlt") parsed.push(args[0]);
  return realCatalog(op, args, input);
};

const clock = () => new Promise((r) => setTimeout(r, 5));
// Refresh as the backends do it: each source's fields merged into its record.
async function refresh() {
  await clock();
  list = await Promise.all(list.map(async (s) => ({ ...s,
    ...(s.key.startsWith("alt:") ? await refreshAltSource(backend, s) : await refreshSource(backend, s)) })));
  await clock();
}
async function load() {
  fetched.length = 0;
  parsed.length = 0;
  await catalog.ensure();
  await clock(); // the cache writes nothing waits for
}

test("a second refresh with the same Release, Packages and JSON downloads and parses nothing", async () => {
  served.release = release("one");
  list = [{ key: "apt", uri: APT, dist: "./", components: [] }, { key: "flat", uri: FLAT, dist: "./", components: [] },
    { key: `alt:${ALT}`, uri: ALT }];
  await refresh();
  await load();
  assert.deepEqual(parsed.sort(), [`alt:${ALT}`, "apt", "flat"]);
  const before = list.map((s) => s.contentAt);
  assert.ok(before.every((t) => t > 0));

  fetched.length = 0;
  await refresh();
  assert.deepEqual(list.map((s) => s.contentAt), before);
  assert.ok(list.every((s, i) => s.updated > before[i]), "`updated` still says it was refreshed");
  // A flat repo with no Release is counted from its Packages; nothing else asks for an index.
  assert.deepEqual(fetched.filter((f) => f.startsWith("packages")), [`packages ${FLAT}`]);
  assert.equal(takeRefreshedText(ALT), null, "no JSON held for a load that won't come");
  await load();
  assert.deepEqual(fetched, []);
  assert.deepEqual(parsed, []);
});

test("changed content is downloaded and parsed again", async () => {
  served.release = release("two");
  served.version = "1.1";
  served.app = "1.1";
  const before = list.map((s) => s.contentAt);
  await refresh();
  assert.ok(list.every((s, i) => s.contentAt > before[i]));
  await load();
  assert.deepEqual(parsed.sort(), [`alt:${ALT}`, "apt", "flat"]);
  assert.ok(fetched.includes(`packages ${APT}`) && fetched.includes(`packages ${FLAT}`));
});

test("a stored copy that is gone is fetched", async () => {
  const db = await openIndexCache();
  await db.clear();
  // A new session's catalog has nothing parsed: asked for by a new signature here (another arch list would do too).
  list = list.map((s) => ({ ...s, contentAt: s.contentAt + 1 }));
  takeRefreshedText(ALT);
  await load();
  assert.deepEqual(fetched.sort(), [`packages ${FLAT}`, `packages ${APT}`, `text ${ALT}`].sort());
});

test("a source whose load failed is tried again by the next refresh, changed or not", async () => {
  served.release = release("three");
  await refresh();
  failing = APT;
  await load();
  assert.ok(fetched.includes(`packages ${APT}`));
  failing = null;
  await load();
  assert.deepEqual(fetched, [], "not before a refresh");
  await refresh();
  await load();
  assert.deepEqual(fetched, [`packages ${APT}`]);
  assert.deepEqual(parsed, ["apt"]);
});

test("the app asks with the validators kept on disk and reuses the text on a 304", async () => {
  const sent = [];
  let etag = '"a"', body = "first";
  const native = fakeNative({ "net.fetch": ({ headers }) => {
    sent.push(headers ?? null);
    if (headers?.["If-None-Match"] === etag) return { status: 304, headers: {}, body: "" };
    return { status: 200, headers: { etag, "last-modified": "Sat, 16 Nov 2026 10:00:00 GMT" }, body: btoa(body) };
  } });
  const app = () => createNativeBackend({ native, sourceOptions: { indexedDB: idb, altDefaults: [] } });
  const read = () => app().text(ALT, { keep: true });
  await app().text(`${ALT}?t=1`);
  await app().text(`${ALT}?t=1`);
  assert.deepEqual(sent.splice(0), [null, null], "only a source's answer is kept");
  assert.equal(await read(), "first");
  assert.equal(await read(), "first", "a new session reads it from disk");
  assert.deepEqual(sent, [null, { "If-None-Match": '"a"', "If-Modified-Since": "Sat, 16 Nov 2026 10:00:00 GMT" }]);
  etag = '"b"';
  body = "second";
  assert.equal(await read(), "second");
  assert.equal(await read(), "second");

  await app().forgetText(ALT);
  sent.length = 0;
  assert.equal(await read(), "second");
  assert.deepEqual(sent, [null], "the copy is gone: a full read");
});

test("content that reads the same after a failed refresh is still unchanged; newly encrypted is a change", async () => {
  served.release = release("four");
  await refresh();
  const [apt] = list;
  const down = { ...backend, text: async () => { throw new Error("no network"); }, packages: async () => { throw new Error("no network"); } };
  const failed = { ...apt, ...(await refreshSource(down, apt)) };
  assert.ok(failed.error);
  assert.equal((await refreshSource(backend, failed)).contentAt, apt.contentAt);

  const gbox = { key: `alt:${ALT}`, uri: ALT, format: "gbox", count: 1, contentAt: 1 };
  const locked = await refreshAltSource({ text: async () => JSON.stringify({ appRepositories: "secret" }) }, gbox);
  assert.ok(locked.unsupported && locked.contentAt > 1);
});
