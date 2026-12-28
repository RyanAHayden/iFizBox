// B644: core/appstore.js, the App Store's category of every app with a bundle ID, in batches, kept across launches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { genreCache, GENRE_TTL, UNKNOWN_TTL } from "./appstore.js";
import { BATCH } from "./applookup.js";
import { fakeDocument, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
// A fake iTunes: every id ending in "x" is unknown, the rest are "Games" (even index) or "Utilities".
function fakeGet(log) {
  return async (url) => {
    const ids = new URL(url).searchParams.get("bundleId").split(",");
    log.push(ids);
    return JSON.stringify({ results: ids.filter((i) => !i.endsWith("x")).map((i) => ({ bundleId: i, primaryGenreName: "Games", version: "1.0" })) });
  };
}
const ids = (n, tail = "") => Array.from({ length: n }, (_, i) => `com.app.n${i}${tail}`);

test("6741 apps are asked in batches, not 500 or one by one, and all get their genre", async () => {
  const log = [];
  const c = genreCache({ get: fakeGet(log), direct: true });
  const all = ids(6741);
  await c.fill(all);
  assert.equal(log.length, Math.ceil(6741 / BATCH));
  assert.ok(log.every((p) => p.length <= BATCH));
  assert.equal(Object.keys(c.genres()).length, 6741);
});

test("an app the App Store doesn't know is kept as unknown and not asked again", async () => {
  const log = [];
  const c = genreCache({ get: fakeGet(log), direct: true });
  await c.fill(["a.b.x", "a.b.game"]);
  assert.equal(c.genreOf("a.b.x"), "");
  assert.equal(c.genreOf("A.B.GAME"), "Games");
  assert.equal(c.genreOf("never.asked"), null);
  assert.equal(Object.keys(c.genres()).length, 1);
  await c.fill(["a.b.x", "a.b.game"]);
  assert.equal(log.length, 1);
});

test("answers are kept on disk across launches", async () => {
  const store = mem(), log = [];
  await genreCache({ get: fakeGet(log), direct: true, store }).fill(ids(120));
  const again = genreCache({ get: fakeGet(log), direct: true, store });
  assert.equal(Object.keys(again.genres()).length, 120);
  const before = log.length;
  await again.fill(ids(120));
  assert.equal(log.length, before);
});

test("kept genres go stale after a month, unknown after a week", async () => {
  let t = 1e12;
  const c = genreCache({ get: fakeGet([]), direct: true, now: () => t });
  await c.fill(["a.b.x", "a.b.game"]);
  t += UNKNOWN_TTL + 1;
  assert.equal(c.genreOf("a.b.x"), null);
  assert.equal(c.genreOf("a.b.game"), "Games");
  t += GENRE_TTL;
  assert.equal(c.genreOf("a.b.game"), null);
});

// B762: the app's own lookups (catalog.js fillGenres) go through the lists' paced queue: Apple allows an address about 20
// requests a minute. The queue lives with the screens, so the page is faked just far enough to load it.
test("4,000 ids without a category send no more than 15 requests in the first minute", async () => {
  globalThis.indexedDB = fakeIndexedDB();
  globalThis.localStorage = memStorage();
  globalThis.document = fakeDocument();
  const sent = [];
  globalThis.fetch = async (url) => {
    sent.push(new URL(url, "https://site.test").searchParams.get("bundleIds").split(","));
    return { ok: true, text: async () => JSON.stringify({ results: [] }) };
  };
  const { fillGenres } = await import("../catalog.js");
  await fillGenres(ids(4000));
  await new Promise((done) => setTimeout(done, 500)); // the queue's pause for the rest of the minute holds no process open
  assert.equal(sent.length, 10, `${sent.length} requests in the first minute`); // of 15: 5 are left for rows on screen
  const { storeAsk } = await import("../screens/storeage.js");
  await storeAsk.get(["com.row.on.screen"]);
  assert.deepEqual(sent.at(-1), ["com.row.on.screen"], "a row doesn't wait behind the categories");
  assert.equal(sent.length, 11);
});

test("onChange fires after batches that answered; a failed batch is asked again next time", async () => {
  let fail = true, calls = 0;
  const log = [];
  const inner = fakeGet(log);
  const c = genreCache({ get: async (u) => { calls++; if (fail) throw new Error("offline"); return inner(u); }, direct: true });
  let told = 0;
  c.onChange(() => told++);
  await c.fill(ids(10));
  assert.equal(told, 0);
  assert.equal(c.pending(), 0);
  fail = false;
  await c.fill(ids(10));
  assert.equal(told, 1);
  assert.equal(calls, 2);
});
