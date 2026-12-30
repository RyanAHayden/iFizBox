// F661: less work each time a source lands (catalog.js run()): the first-seen store is read once per pass and the
// worker is asked only for the versions of the sources that landed. Made-up sources. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB, memStorage } from "./fakes.test-helper.js";

// Counts the reads of the whole first-seen store.
let reads = 0;
const idb = fakeIndexedDB();
const open = idb.open.bind(idb);
idb.open = (name, version) => {
  const req = open(name, version);
  if (name !== "ifizbox-changes") return req;
  let ready;
  Object.defineProperty(req, "onsuccess", { set: (f) => { ready = f; }, get: () => () => {
    const db = req.result, transaction = db.transaction.bind(db); // the fake hands every open the same db
    if (!db.counted) db.transaction = (n, mode) => {
      const tx = transaction(n, mode), objectStore = tx.objectStore.bind(tx);
      tx.objectStore = (...a) => {
        const s = objectStore(...a);
        return { ...s, getAll: () => { reads++; return s.getAll(); } };
      };
      return tx;
    };
    db.counted = true;
    ready?.();
  } });
  return req;
};
globalThis.indexedDB = idb;
globalThis.localStorage = memStorage();
globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => "" });

const { catalog } = await import("./catalog.js");
const { getBackend, getParser } = await import("./backend.js");
const { openSeenStore } = await import("./core/changes.js");

const N = 40;
const url = (i) => `https://s${i}.made-up.test/apps.json`;
const json = (i, version) => JSON.stringify({ name: `S${i}`, apps: [{ name: `App ${i}`, bundleIdentifier: `com.x.app${i}`, developerName: "D",
  versions: [{ version, date: "2026-01-01", size: 1000, downloadURL: `https://s${i}.made-up.test/a.ipa` }] }] });
const sources = (updated) => Array.from({ length: N }, (_, i) => ({ key: `alt:${url(i)}`, uri: url(i), updated }));

const parser = getParser();
const realCatalog = parser.catalog;
const asked = []; // the source keys of each versions question
parser.catalog = (op, args, input) => {
  if (op === "versions") asked.push(args[0]);
  return realCatalog(op, args, input);
};

// Each source's text waits until the test lets it through.
let waiting = new Map();
let version = "1.0", list = [];
const backend = getBackend();
backend.sources = async () => list;
backend.text = (u) => new Promise((resolve) => { waiting.set(u, () => resolve(json(Number(/s(\d+)\./.exec(u)[1]), version))); });

const until = async (ok) => {
  for (const end = Date.now() + 10_000; !ok();) {
    assert.ok(Date.now() < end, "timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
};

// One pass, its sources landing one at a time: the next is let through once the last one's partial filing was told.
async function pass() {
  let told = 0;
  const off = catalog.onPartial(() => told++);
  const done = catalog.ensure();
  await until(() => waiting.size === N);
  for (let i = 0; i < N; i++) {
    waiting.get(url(i))();
    if (i < N - 1) await until(() => told > i);
  }
  await done;
  off();
  waiting = new Map();
}

const records = async () => {
  const store = await openSeenStore({ indexedDB: idb });
  const all = await store.all();
  store.close();
  return all.map((r) => [r.key, r.id, r.version]).sort();
};
const expected = (versions) => versions.flatMap((v) => Array.from({ length: N }, (_, i) => [`alt:${url(i)}`, `com.x.app${i}`, v])).sort();

test("sources landing one at a time: one read of the store, each asked about once", async () => {
  list = sources(0);
  reads = 0;
  await pass();
  assert.equal(reads, 1);
  assert.deepEqual(asked.map((k) => k.length), Array(N).fill(1));
  assert.deepEqual(asked.flat(), list.map((s) => s.key));
  assert.deepEqual(await records(), expected(["1.0"]));
});

test("the next pass reads it once again and files the new versions", async () => {
  list = sources(Date.now() + 1000);
  version = "1.1";
  reads = 0;
  asked.length = 0;
  await pass();
  assert.equal(reads, 1);
  assert.equal(asked.flat().length, N);
  assert.deepEqual(await records(), expected(["1.0", "1.1"]));
});
