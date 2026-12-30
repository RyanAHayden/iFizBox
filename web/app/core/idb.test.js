import { test } from "node:test";
import assert from "node:assert/strict";
import { openIndexCache, INDEX_CACHE_FAILED } from "./cache.js";
import { openSourceStore, SOURCE_STORE_FAILED } from "./sources.js";
import { openAppStore, apps, APP_STORE_FAILED } from "./installed.js";
import { withAltSources, ALT_STORE_FAILED } from "./altstore.js";
import { openIpaStore, IPA_STORE_FAILED, addSiteFile } from "./myipas.js";
import { saveIdentity, loadIdentity, clearIdentity, IDENTITY_STORE_FAILED } from "../signing/identity.js";
import { fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

// A fake IndexedDB the "browser" can end: while `bad.left` > 0 a transaction is aborted with no error (or, with
// `bad.closed`, refused as on a closed connection; with `bad.requestError`, its request fails first and the event
// bubbles to tx.onerror, as a real abort does). While `bad.openLeft` > 0 an open fails. `bad.opens` counts the
// connections made.
function endingIndexedDB(bad) {
  const real = fakeIndexedDB();
  return {
    open(name, version) {
      const req = {};
      const inner = real.open(name, version);
      inner.onupgradeneeded = () => { req.result = inner.result; req.onupgradeneeded?.(); };
      inner.onsuccess = () => {
        if (bad.openLeft > 0) {
          bad.openLeft--;
          req.error = Object.assign(new Error("server lost"), { name: bad.openName ?? "UnknownError" });
          req.onerror?.();
          return;
        }
        const db = inner.result;
        bad.opens = (bad.opens ?? 0) + 1;
        req.result = {
          objectStoreNames: db.objectStoreNames, createObjectStore: (...a) => db.createObjectStore(...a),
          close: () => db.close(),
          transaction(n, mode) {
            if (!(bad.left > 0)) return db.transaction(n, mode);
            bad.left--;
            if (bad.closed) throw Object.assign(new Error("closing"), { name: "InvalidStateError" });
            const request = () => ({ error: bad.requestError });
            const tx = { error: bad.error, objectStore: () => ({ put: request, get: request, getAll: request, delete: request }) };
            setTimeout(() => (bad.requestError ? tx.onerror : tx.onabort)?.(), 0);
            return tx;
          },
        };
        req.onsuccess?.();
      };
      return req;
    },
  };
}

const stores = [
  ["index cache", (indexedDB) => openIndexCache({ indexedDB }), (s) => s.put("k", "v"), (s) => s.get("k"), INDEX_CACHE_FAILED],
  ["source store", (indexedDB) => openSourceStore({ indexedDB, defaults: [] }), (s) => s.put({ key: "k" }), (s) => s.get("k"), SOURCE_STORE_FAILED],
  ["app store", (indexedDB) => openAppStore({ indexedDB }), (s) => s.put({ id: "k" }), (s) => s.all(), APP_STORE_FAILED],
  ["IPA store", (indexedDB) => openIpaStore({ indexedDB }), (s) => s.put("k", "v"), (s) => s.get("k"), IPA_STORE_FAILED],
];

for (const [what, open, write, read, failed] of stores) {
  test(`${what}: a transaction the browser ends is retried on a fresh connection`, async () => {
    for (const closed of [false, true]) {
      const bad = { closed };
      const store = await open(endingIndexedDB(bad));
      const opens = bad.opens;
      bad.left = 1;
      await write(store);
      assert.equal(bad.opens, opens + 1);
      assert.ok(await read(store));
    }
  });

  test(`${what}: ended every time reads as a plain sentence`, async () => {
    const bad = {};
    const store = await open(endingIndexedDB(bad));
    bad.left = 4;
    await assert.rejects(write(store), { message: failed });
    await write(store);
  });

  // B745: just back from the background WebKit's database server can stay gone for more than one try.
  test(`${what}: the first two reopens fail, the third works`, async () => {
    const bad = {};
    const store = await open(endingIndexedDB(bad));
    await write(store);
    Object.assign(bad, { left: 1, openLeft: 2 });
    assert.ok(await read(store));
  });
}

test("B745: an abort that reaches onerror through its request is the connection ending too", async () => {
  const bad = {};
  const store = await openAppStore({ indexedDB: endingIndexedDB(bad) });
  await store.put({ id: "a" });
  Object.assign(bad, { left: 1, requestError: Object.assign(new Error("The transaction was aborted"), { name: "AbortError" }) });
  assert.deepEqual(await store.all(), [{ id: "a" }]);
});

test("B745: a first open refused as closing is tried again, not taken for a browser with no storage", async () => {
  const bad = { openLeft: 1, openName: "InvalidStateError" };
  const store = await openAppStore({ indexedDB: endingIndexedDB(bad) });
  assert.deepEqual(await store.all(), []);
  assert.equal(bad.openLeft, 0);
});

test("B745: the error's name is logged", async (t) => {
  const lines = [];
  t.mock.method(console, "warn", (...a) => lines.push(a.join(" ")));
  const bad = {};
  const store = await openAppStore({ indexedDB: endingIndexedDB(bad) });
  Object.assign(bad, { left: 1, error: Object.assign(new Error("lost"), { name: "UnknownError" }) });
  await store.all();
  assert.match(lines.join("\n"), /apps.*UnknownError: lost/);
});

test("a real error is passed on, with no retry", async () => {
  const bad = {};
  const store = await openIndexCache({ indexedDB: endingIndexedDB(bad) });
  Object.assign(bad, { left: 1, error: Object.assign(new Error("full"), { name: "QuotaExceededError" }) });
  await assert.rejects(store.put("k", "v"), { name: "QuotaExceededError" });
  assert.equal(bad.opens, 1);
});

test("an UnknownError abort is retried once, then a plain sentence", async () => {
  const bad = {};
  const store = await openIndexCache({ indexedDB: endingIndexedDB(bad) });
  bad.error = Object.assign(new Error("Attempt to delete range from database without an in-progress transaction"), { name: "UnknownError" });
  const opens = bad.opens;
  bad.left = 1;
  await store.put("k", "v");
  assert.equal(bad.opens, opens + 1);
  bad.left = 4;
  await assert.rejects(store.put("k", "v"), { message: INDEX_CACHE_FAILED });
});

test("calls that find the connection ended all get through", async () => {
  const bad = {};
  const store = await openIndexCache({ indexedDB: endingIndexedDB(bad) });
  bad.left = 3;
  await Promise.all(["a", "b", "c"].map((k) => store.put(k, k)));
  assert.equal(bad.opens, 2, "one reopen shared");
});

// The AltStore list's store has no export of its own: it is reached through withAltSources.
test("AltStore list: retried once, then a plain sentence", async () => {
  const bad = {};
  const calls = withAltSources({ sources: async () => [] }, {}, { indexedDB: endingIndexedDB(bad) });
  assert.deepEqual(await calls.sources(), []);
  const opens = bad.opens;
  bad.left = 1;
  assert.deepEqual(await calls.sources(), []);
  assert.equal(bad.opens, opens + 1);
  bad.left = 4; // B827: a list that can't be read says so, never comes back empty
  await assert.rejects(calls.sources(), { message: ALT_STORE_FAILED });
  bad.left = 4;
  await assert.rejects(calls.removeSource("alt:https://a.example/"), { message: ALT_STORE_FAILED });
});

test("Add IPA: a store ended twice shows the store's sentence as it is", async () => {
  const bad = {};
  const store = await openIpaStore({ indexedDB: endingIndexedDB(bad) });
  bad.left = 4;
  const file = { name: "a.ipa", size: 1 };
  const read = async () => ({ name: "A", bundleId: "com.a" });
  await assert.rejects(addSiteFile(file, { storage: memStorage(), store, read }), { message: IPA_STORE_FAILED });
});

test("signing identity: a save whose read failed rejects and keeps the stored identity", async () => {
  const bad = {};
  globalThis.indexedDB = endingIndexedDB(bad);
  try {
    await saveIdentity({ p12Name: "a.p12", profile: "P" });
    bad.left = 4; // the read (and its retries) is ended; the write would work
    await assert.rejects(saveIdentity({ password: "pw" }), { message: IDENTITY_STORE_FAILED });
    const kept = await loadIdentity();
    assert.equal(kept.p12Name, "a.p12");
    assert.equal(kept.profile, "P");
    assert.equal(kept.password, undefined);
  } finally { delete globalThis.indexedDB; }
});

// Signing's identity opens its database through globalThis.indexedDB, a connection for each transaction.
test("signing identity: retried once, then a plain sentence", async () => {
  const bad = {};
  globalThis.indexedDB = endingIndexedDB(bad);
  try {
    await saveIdentity({ p12Name: "a.p12" });
    bad.left = 1;
    assert.equal((await loadIdentity()).p12Name, "a.p12");
    bad.left = 1;
    await clearIdentity();
    assert.equal(await loadIdentity(), null);
    bad.left = 4;
    await assert.rejects(clearIdentity(), { message: IDENTITY_STORE_FAILED });
  } finally { delete globalThis.indexedDB; }
});

// B745: a database that would not open just now is not a device without one: nothing is kept in an empty stand-in.
test("apps(): an open that keeps failing is tried again later, never replaced by an empty store", async () => {
  const bad = { openLeft: 0 };
  const idb = endingIndexedDB(bad);
  const first = await openAppStore({ indexedDB: idb });
  await first.put({ id: "a" });
  globalThis.indexedDB = idb;
  try {
    bad.openLeft = 4;
    await assert.rejects(apps(), { message: APP_STORE_FAILED });
    assert.deepEqual((await (await apps()).all()).map((r) => r.id), ["a"]);
  } finally { delete globalThis.indexedDB; }
});
