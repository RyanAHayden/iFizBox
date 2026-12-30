// F499: an app's details page refetches its source on a pull and draws again (screens/detailspull.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshPage, refreshSourcePage } from "./detailspull.js";
import { retrySource } from "./sources.js";
import { canisterKey } from "./canisterpage.js";
import { catalog } from "../catalog.js";
import { getBackend } from "../backend.js";
import { fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => "" });

function fakeBody({ connected = true } = {}) {
  const body = { isConnected: connected, children: [{ className: "pull-clip" }, { className: "group" }], cleared: null,
    replaceChildren(...k) { body.cleared = k; body.children = k; } };
  return body;
}

test("B837: after the pull the page is drawn from the refetched list, not the one loaded before", async () => {
  const KEY = "alt:https://alt.made-up.test/apps.json"; // made up
  const then = Date.now(); // real clock times: a stored copy older than the source's last change isn't used
  let version = "1.0";
  let source = { key: KEY, uri: KEY.slice(4), updated: then, contentAt: then };
  const backend = getBackend();
  backend.sources = async () => [source];
  backend.text = async () => JSON.stringify({ name: "Alt", apps: [{ name: "App", bundleIdentifier: "com.x.app", developerName: "D",
    versions: [{ version, date: "2026-01-01", size: 1000, downloadURL: "https://alt.made-up.test/a.ipa" }] }] });
  backend.refreshSources = async (onEach) => {
    version = "2.0";
    source = { ...source, updated: then + 60_000, contentAt: then + 60_000 };
    onEach(source);
    return [source];
  };
  await catalog.ensure();
  assert.equal((await catalog.package("com.x.app", KEY)).stanza.version, "1.0");

  // the real refetch (screens/sources.js retrySource) and the real catalog; no app around it to reload the catalog
  const drawn = [];
  assert.equal(await refreshPage(fakeBody(), KEY, "com.x.app", async (f) => drawn.push(f.stanza.version),
    { retry: (k) => retrySource(null, k) }), true);
  assert.deepEqual(drawn, ["2.0"]);

  // B845: the same pull from a preview's page, whose key is made from the repo's URL
  version = "3.0";
  backend.refreshSources = async (onEach) => {
    source = { ...source, updated: then + 120_000, contentAt: then + 120_000 };
    onEach(source);
    return [source];
  };
  assert.equal(await refreshPage(fakeBody(), canisterKey({ uri: source.uri }), "com.x.app", async (f) => drawn.push(f.stanza.version),
    { retry: (k) => retrySource(null, k) }), true);
  assert.deepEqual(drawn, ["2.0", "3.0"]);
});

test("B838: a source's page is drawn from the refetched list while another source's download is still out", async () => {
  const [A, B] = ["a", "b"].map((n) => `alt:https://${n}.made-up.test/apps.json`); // made up
  const then = Date.now();
  const version = { a: "1.0", b: "1.0" };
  const sources = [A, B].map((key) => ({ key, uri: key.slice(4), updated: then, contentAt: then }));
  let release = () => {};
  let hang = false;
  let delay = 0;
  const backend = getBackend();
  backend.sources = async () => [...sources];
  backend.text = async (url) => {
    const n = url.includes("//a.") ? "a" : "b";
    const text = JSON.stringify({ name: n, apps: [{ name: n, bundleIdentifier: `com.x.${n}`, developerName: "D",
      versions: [{ version: version[n], date: "2026-01-01", size: 1000, downloadURL: `https://${n}.made-up.test/a.ipa` }] }] });
    if (n === "b" && hang) await new Promise((resolve) => { release = resolve; });
    if (n === "a" && delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return text;
  };
  backend.refreshSources = async (onEach, { filter }) => {
    const i = sources.findIndex(filter);
    sources[i] = { ...sources[i], updated: then + 60_000, contentAt: then + 60_000 };
    onEach(sources[i]);
    return [sources[i]];
  };
  await catalog.ensure();
  assert.equal((await catalog.package("com.x.a", A)).stanza.version, "1.0");

  const ctx = { loadData: () => catalog.ensure() }; // as app.js: the real refetch feeds the catalog
  hang = true;
  assert.equal(await retrySource(ctx, B), true); // its catalog load stays out
  version.a = "2.0";
  delay = 5;
  const drawn = [];
  setTimeout(() => release(), 20);
  assert.equal(await refreshSourcePage(fakeBody(), A, async () => drawn.push((await catalog.package("com.x.a", A)).stanza.version),
    { retry: (k) => retrySource(ctx, k) }), true);
  assert.deepEqual(drawn, ["2.0"]);
});

test("B839: a pulled page is drawn from the new list without waiting for another source's download", async () => {
  const [C, D] = ["c", "d"].map((n) => `alt:https://${n}.made-up.test/apps.json`); // made up
  const then = Date.now();
  let version = "1.0";
  const sources = [C, D].map((key) => ({ key, uri: key.slice(4), updated: then, contentAt: then }));
  let release = () => {};
  let hang = false;
  const backend = getBackend();
  backend.sources = async () => [...sources];
  backend.text = async (url) => {
    const n = url.includes("//c.") ? "c" : "d";
    const text = JSON.stringify({ name: n, apps: [{ name: n, bundleIdentifier: `com.x.${n}`, developerName: "D",
      versions: [{ version: n === "c" ? version : "1.0", date: "2026-01-01", size: 1000, downloadURL: `https://${n}.made-up.test/a.ipa` }] }] });
    if (n === "d" && hang) await new Promise((resolve) => { release = resolve; });
    return text;
  };
  let pulls = 0;
  backend.refreshSources = async (onEach, { filter }) => {
    const i = sources.findIndex(filter);
    pulls += 1;
    sources[i] = { ...sources[i], updated: then + pulls * 60_000, contentAt: then + pulls * 60_000 };
    onEach(sources[i]);
    return [sources[i]];
  };
  await catalog.ensure();
  const ctx = { loadData: () => catalog.ensure() };
  hang = true;
  assert.equal(await retrySource(ctx, D), true); // its download stays out
  const within = (pull) => Promise.race([pull, new Promise((resolve) => setTimeout(resolve, 1000, "still waiting"))]);
  const retry = (k) => retrySource(ctx, k);
  const drawn = [];
  try {
    version = "2.0";
    assert.equal(await within(refreshSourcePage(fakeBody(), C,
      async () => drawn.push((await catalog.partial.package("com.x.c", C)).stanza.version), { retry })), true);
    version = "3.0";
    assert.equal(await within(refreshPage(fakeBody(), C, "com.x.c", async (f) => drawn.push(f.stanza.version), { retry })), true);
    assert.deepEqual(drawn, ["2.0", "3.0"]);
  } finally {
    hang = false;
    release();
    await catalog.ensure();
  }
});

// B845: a preview page's route keeps its temporary key, which is no source's, after its repo was added.
test("B845: a pull on a preview's key refetches the source added from it, then draws the page", async () => {
  const uri = "https://repo.made-up.test/";
  const key = canisterKey({ uri });
  const sources = async () => [{ key: "other", uri: "https://other.made-up.test/" }, { key: "added", uri }];
  const tried = [];
  const retry = async (k) => { tried.push(k); return k === "added"; }; // as retrySource: no such source, no refresh
  let loaded = false; // the page may say "its packages aren't loaded": the pull is what loads them
  const fresh = async (i, k) => (loaded && k === "added" ? { key: k } : null);
  const drawn = [];
  assert.equal(await refreshPage(fakeBody(), key, "com.x.app", async (f) => drawn.push(f.key),
    { sources, retry, fresh, load: async () => { loaded = true; } }), true);
  assert.deepEqual(tried, ["added"]);
  assert.deepEqual(drawn, ["added"]);
});

test("B845: of two sources at the preview's repo URL, the pull refetches the one that has the package", async () => {
  const uri = "https://suites.made-up.test/";
  const tried = [];
  await refreshPage(fakeBody(), canisterKey({ uri }), "com.x.app", async () => {}, {
    sources: async () => [{ key: "one", uri }, { key: "two", uri }], retry: async (k) => { tried.push(k); return true; },
    fresh: async (i, k) => (k === "two" ? { key: k } : null), load: async () => {} });
  assert.deepEqual(tried, ["two"]);
});

test("B845: a pull on a preview whose repo is not added leaves the page", async () => {
  assert.equal(await refreshPage(fakeBody(), canisterKey({ uri: "https://no.made-up.test/" }), "com.x.app",
    async () => assert.fail("drawn"), { sources: async () => [], retry: async () => assert.fail("retried"), fresh: async () => null }), false);
});

test("F499: the source is refetched, then the page drawn from the newest row; the pull area stays", async () => {
  const body = fakeBody();
  const calls = [];
  const ok = await refreshPage(body, "*", "app1", async (f) => calls.push(["draw", f]),
    { retry: async (k) => { calls.push(["retry", k]); return true; }, fresh: async () => ({ v: 2, key: "alt:x" }),
      load: async () => calls.push("load") });
  assert.equal(ok, true);
  // the package's source, not the route's "*"; B837: the catalog reads the new list before the page is drawn
  assert.deepEqual(calls, [["retry", "alt:x"], "load", ["draw", { v: 2, key: "alt:x" }]]);
  assert.deepEqual(body.cleared, [{ className: "pull-clip" }]);
});

test("F499: a refresh that did not run, or a page that went away, leaves the page as it is", async () => {
  const body = fakeBody();
  const load = async () => {};
  assert.equal(await refreshPage(body, "k", "i", async () => assert.fail("drawn"), { retry: async () => false, fresh: async () => ({}), load }), false);
  const gone = fakeBody({ connected: false });
  assert.equal(await refreshPage(gone, "k", "i", async () => assert.fail("drawn"), { retry: async () => true, fresh: async () => ({}), load }), false);
  assert.equal(body.cleared, null);
});

test("F607: a source's page refetches that source alone, then draws again; the pull area stays", async () => {
  const body = fakeBody();
  const calls = [];
  const ok = await refreshSourcePage(body, "alt:x", async () => calls.push("redraw"),
    { retry: async (k) => { calls.push(["retry", k]); return true; }, load: async () => calls.push("load") });
  assert.equal(ok, true);
  assert.deepEqual(calls, [["retry", "alt:x"], "load", "redraw"]); // B838
  assert.deepEqual(body.cleared, [{ className: "pull-clip" }]);
});

test("F607: a refresh that did not run, or a page that went away, leaves the source's page as it is", async () => {
  const body = fakeBody();
  assert.equal(await refreshSourcePage(body, "k", async () => assert.fail("drawn"), { retry: async () => false }), false);
  assert.equal(await refreshSourcePage(fakeBody({ connected: false }), "k", async () => assert.fail("drawn"), { retry: async () => true }), false);
  assert.equal(await refreshSourcePage(body, null, async () => assert.fail("drawn"), { retry: async () => assert.fail("retried") }), false);
  assert.equal(body.cleared, null);
});
