// F499: an app's details page refetches its source on a pull and draws again (screens/detailspull.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshPage, refreshSourcePage } from "./detailspull.js";
import { retrySource } from "./sources.js";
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
    { retry: async (k) => { calls.push(["retry", k]); return true; } });
  assert.equal(ok, true);
  assert.deepEqual(calls, [["retry", "alt:x"], "redraw"]);
  assert.deepEqual(body.cleared, [{ className: "pull-clip" }]);
});

test("F607: a refresh that did not run, or a page that went away, leaves the source's page as it is", async () => {
  const body = fakeBody();
  assert.equal(await refreshSourcePage(body, "k", async () => assert.fail("drawn"), { retry: async () => false }), false);
  assert.equal(await refreshSourcePage(fakeBody({ connected: false }), "k", async () => assert.fail("drawn"), { retry: async () => true }), false);
  assert.equal(await refreshSourcePage(body, null, async () => assert.fail("drawn"), { retry: async () => assert.fail("retried") }), false);
  assert.equal(body.cleared, null);
});
