// F662: Refresh starts the sources that failed last time after the healthy ones, so 8 dead ones (a whole wave) don't
// hold up the rest. Each case refreshes once with the dead ones not answering (they are listed first, by name, and
// get their failure), then again: every good one must be done before any dead one runs out of time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { healthyFirst } from "./health.js";
import { sourceCalls } from "./sources.js";
import { withAltSources } from "./altstore.js";
import { createNativeBackend } from "../backend-native.js";
import { createFakeNative, makeFixture } from "../../../native/fake/fake-native.mjs";
import { fakeIndexedDB } from "../fakes.test-helper.js";

const DEAD = Array.from({ length: 8 }, (_, i) => `a-dead${i}`);
const GOOD = Array.from({ length: 8 }, (_, i) => `b-good${i}`);
const ALL = [...DEAD, ...GOOD];
const PKG = (n) => `Package: com.${n}.tweak\nVersion: 1\nArchitecture: iphoneos-arm64\nFilename: a.deb\nSize: 1\n`;
const RELEASE = (n) => `Origin: ${n}\nArchitectures: iphoneos-arm64\n`;
const host = (url) => new URL(url).hostname.replace(/\.test$/, "");

// The second Refresh: the order the records land in, and that the list on screen keeps its own order.
async function check(calls) {
  await calls.refreshSources();
  const before = (await calls.sources()).map((s) => s.uri);
  assert.deepEqual(before.map(host), ALL, "the dead ones are listed first");
  const landed = [];
  const rows = await calls.refreshSources((s) => landed.push(s));
  assert.deepEqual(landed.slice(0, 8).map((s) => host(s.uri)).sort(), GOOD);
  for (const s of landed.slice(0, 8)) assert.equal(s.error ?? null, null, s.uri);
  for (const s of landed.slice(8)) assert.match(s.error, /Not responding/);
  assert.deepEqual(rows.map((s) => s.uri), before, "the answer keeps the list's order");
  assert.deepEqual((await calls.sources()).map((s) => s.uri), before);
}

test("F662: healthyFirst starts by failures, ties in place, results in the list's order", async () => {
  const list = [{ n: "a", failures: 3 }, { n: "b", failures: 0 }, { n: "c", error: "old record" }, { n: "d" }, { n: "e", failures: 1 }];
  const started = [];
  const out = await healthyFirst(list, 1, async (s) => { started.push(s.n); return s.n; });
  assert.deepEqual(started, ["b", "d", "c", "e", "a"]);
  assert.deepEqual(out, ["a", "b", "c", "d", "e"]);
});

test("F662: the site's APT sources", async () => {
  let hanging = false;
  const answer = (url, value) => (hanging && host(url).startsWith("a-dead") ? new Promise(() => {}) : Promise.resolve(value));
  const backend = {
    packages: (dir) => answer(dir, { text: PKG(host(dir)), source: dir + "Packages", cached: false }),
    text: (url) => answer(url, RELEASE(host(url))),
    fetch: (url) => answer(url, null).then(() => new Response(RELEASE(host(url)), { status: url.endsWith("Release") ? 200 : 404 })),
  };
  const calls = sourceCalls(backend, { indexedDB: fakeIndexedDB(), tweakDefaults: [], timeout: 1000 });
  for (const n of ALL) await calls.addSource(`https://${n}.test/`);
  hanging = true;
  await check(calls);
});

test("F662: AltStore sources", async () => {
  let hanging = false;
  const json = (n) => JSON.stringify({ name: n, apps: [{ name: n, bundleIdentifier: `com.${n}`, version: "1",
    downloadURL: `https://${n}.test/a.ipa` }] });
  const text = (url) => (hanging && host(url).startsWith("a-dead") ? new Promise(() => {}) : Promise.resolve(json(host(url))));
  const backend = { text, fetch: async (url) => new Response(await text(url)) };
  const apt = { sources: async () => [], addSource: async () => {}, removeSource: async () => {}, refreshSources: async () => [] };
  const calls = withAltSources(apt, backend, { indexedDB: fakeIndexedDB(), altDefaults: [], timeout: 1000 });
  for (const n of ALL) await calls.addSource(`https://${n}.test/apps.json`);
  hanging = true;
  await check(calls);
});

test("F662: the jailbreak app's read after apt-get update", async (t) => {
  const fx = makeFixture();
  t.after(fx.cleanup);
  const net = {};
  for (const n of ALL) {
    if (GOOD.includes(n)) writeFileSync(join(fx.remote, "lists", `${n}.test_._Packages`), PKG(n));
    net[`https://${n}.test/Packages`] = PKG(n);
    net[`https://${n}.test/Release`] = RELEASE(n);
  }
  const native = createFakeNative({ prefix: fx.prefix, remote: fx.remote, net });
  let hanging = false;
  const wrapped = { ...native, call: (method, params, onEvent) =>
    (hanging && /^net\./.test(method) && String(params?.url ?? params?.dir ?? "").includes("a-dead")
      ? new Promise(() => {}) : native.call(method, params, onEvent)) };
  const backend = createNativeBackend({ native: wrapped,
    sourceOptions: { indexedDB: fakeIndexedDB(), mode: "jailbreak", timeout: 1000 } });
  for (const n of ALL) await backend.addSource(`https://${n}.test/`);
  hanging = true;
  // The fixture's own sources (if any) are not part of this.
  const mine = (s) => String(s.uri).includes(".test/");
  await check({
    sources: async () => (await backend.sources()).filter(mine),
    refreshSources: (onEach = () => {}) => backend.refreshSources(onEach, { filter: mine }),
  });
});
