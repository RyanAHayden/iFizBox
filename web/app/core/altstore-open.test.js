// B827: a source database that fails to open once must not leave Sources empty for the rest of the session.
import { test } from "node:test";
import assert from "node:assert/strict";
import { withAltSources, altKey, ALT_STORE_FAILED } from "./altstore.js";
import { sourceCalls, openSourceStore, SOURCE_STORE_FAILED } from "./sources.js";
import { createNativeBackend } from "../backend-native.js";
import { fakeIndexedDB, fakeNative } from "../fakes.test-helper.js";

// Opens fail while `bad.left` > 0 (every one, for the databases whose name `bad.only` matches).
function flaky(real, bad) {
  return {
    open(name, version) {
      if (!(bad.left > 0) || (bad.only && !bad.only.test(name))) return real.open(name, version);
      bad.left--;
      if (bad.throws) throw Object.assign(new Error("no storage here"), { name: bad.throws });
      const req = {};
      setTimeout(() => { req.error = Object.assign(new Error("server lost"), { name: "UnknownError" }); req.onerror?.(); }, 0);
      return req;
    },
  };
}

const ALT = "https://apps.example/apps.json";
const TWEAK = { key: "https://repo.example/", uri: "https://repo.example/", name: "Repo" };
const NONE = { sources: async () => [] };

// What the phone holds from an earlier session: one app source (the default one deleted) and one Tweak Source.
async function saved() {
  const idb = fakeIndexedDB();
  const first = withAltSources(NONE, {}, { indexedDB: idb, altDefaults: ["https://default.example/apps.json", ALT] });
  await first.sources();
  await first.removeSource(altKey("https://default.example/apps.json"));
  for (const name of ["ifizbox-sources", "ifizbox-native-sources"]) {
    const store = await openSourceStore({ indexedDB: idb, name, defaults: [] });
    await store.put({ ...TWEAK, added: true });
  }
  return idb;
}

const builds = {
  "app sources": [(indexedDB) => withAltSources(NONE, {}, { indexedDB, altDefaults: ["https://default.example/apps.json"] }),
    [altKey(ALT)], ALT_STORE_FAILED, /altsources/],
  "Tweak Sources": [(indexedDB) => sourceCalls({}, { indexedDB, tweakDefaults: [TWEAK] }), [TWEAK.key], SOURCE_STORE_FAILED, /-sources$/],
  "the jailbreak app's sources": [(indexedDB) => createNativeBackend({ native: fakeNative({ "apt.sources": [] }, { mode: "jailbreak" }),
    sourceOptions: { mode: "jailbreak", indexedDB, altDefaults: [], tweakDefaults: [] } }),
    [altKey(ALT), TWEAK.key], SOURCE_STORE_FAILED, /native-sources$/],
};
const keys = async (calls) => (await calls.sources()).map((s) => s.key).sort();

for (const [what, [make, want, failed, only]] of Object.entries(builds)) {
  test(`${what}: the first open fails, the next works: the saved sources show`, async () => {
    const bad = { left: 1, only };
    const calls = make(flaky(await saved(), bad));
    assert.deepEqual(await keys(calls), [...want].sort());
    assert.equal(bad.left, 0);
  });

  test(`${what}: every open fails: sources() rejects, and they show once one works, in the same session`, async () => {
    const bad = { left: Infinity, only };
    const calls = make(flaky(await saved(), bad));
    await assert.rejects(calls.sources(), { message: failed });
    await assert.rejects(calls.sources(), { message: failed });
    bad.left = 0;
    assert.deepEqual(await keys(calls), [...want].sort(), "nothing seeded or written over");
  });
}

test("a list that opens but can't be read rejects too", async () => {
  const real = await saved();
  const bad = { read: false };
  const idb = { open(name, version) {
    const req = {};
    const inner = real.open(name, version);
    inner.onsuccess = () => {
      const d = inner.result;
      req.result = { close() {}, transaction(n, mode) {
        if (bad.read && n === "sources") throw Object.assign(new Error("full"), { name: "DataError" });
        return d.transaction(n, mode);
      } };
      req.onsuccess?.();
    };
    return req;
  } };
  const calls = withAltSources(NONE, {}, { indexedDB: idb });
  bad.read = true;
  await assert.rejects(calls.sources(), { name: "DataError" });
});

test("no storage at all stays an empty app source list", async () => {
  const none = flaky(fakeIndexedDB(), { left: Infinity, throws: "SecurityError" });
  const calls = withAltSources(NONE, {}, { indexedDB: none });
  assert.deepEqual(await calls.sources(), []);
  assert.deepEqual(await calls.sources(), []);
  assert.deepEqual(await withAltSources(NONE, {}, {}).sources(), [], "no indexedDB at all");
  await assert.rejects(sourceCalls({}, { indexedDB: none }).sources(), { name: "SecurityError" }, "Tweak Sources, as before");
});

test("a private window that refuses with InvalidStateError stays an empty app source list", async () => {
  const idb = { open() {
    const req = { error: Object.assign(new Error("refused"), { name: "InvalidStateError" }) };
    setTimeout(() => req.onerror(), 0);
    return req;
  } };
  assert.deepEqual(await withAltSources(NONE, {}, { indexedDB: idb }).sources(), []);
});
