// F469: opening a shared /app?id=…&source=… link (app-link.js openSharedApp).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { openSharedApp, listedSource, appPageRoute } from "./app-link.js";
import { format, parse } from "./router.js";

test("the app's page is a route the router takes and reads back", () => {
  const route = appPageRoute("com.x.y", "alt:https://a.example/apps.json");
  assert.deepEqual(parse(format(route)), route);
});

const URL_ = "https://a.example/apps.json";
const REC = { key: `alt:${URL_}`, uri: URL_, kind: "altstore", format: "altstore", updated: 1 };
const LINK = { id: "com.x.y", source: URL_ };
const at = (key) => format(appPageRoute("com.x.y", key)); // the hash the router would show

function rig({ list = [], added = null, has = false } = {}) {
  const calls = [];
  const screen = {
    loadNew: async () => { calls.push("load"); },
    isLoading: () => false,
    onSettled: () => () => {},
  };
  const deps = {
    backend: { sources: async () => list },
    ctx: { loadData: async () => { calls.push("data"); } },
    add: async (url) => { calls.push(`add ${url}`); return added; },
    sourcesScreen: async () => screen,
    has: async () => has,
    go: (route) => calls.push(`go ${format(route)}`),
  };
  return { calls, deps };
}

test("a listed source is found in any spelling of its URL", () => {
  assert.equal(listedSource([REC], "http://www.a.example/apps.json/"), REC);
  assert.equal(listedSource([REC], "https://b.example/apps.json"), null);
});

test("a source already listed and loaded: straight to the app's page", async () => {
  const { calls, deps } = rig({ list: [REC] });
  assert.deepEqual(await openSharedApp(LINK, deps), appPageRoute("com.x.y", REC.key));
  assert.deepEqual(calls, ["data", "data", `go ${at(REC.key)}`]);
});

test("a missing source is offered, loaded, then the page opens", async () => {
  const { calls, deps } = rig({ added: { ...REC, updated: null } });
  await openSharedApp(LINK, deps);
  assert.deepEqual(calls, [`add ${URL_}`, "load", "data", "data", `go ${at(REC.key)}`]);
});

test("waits for a load already under way before opening", async () => {
  const { calls, deps } = rig({ added: { ...REC, updated: null } });
  let settle;
  deps.sourcesScreen = async () => ({
    loadNew: async () => {},
    isLoading: () => true,
    onSettled: (f) => { settle = f; return () => {}; },
  });
  const done = openSharedApp(LINK, deps);
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.some((c) => c.startsWith("go")), false);
  settle();
  await done;
  assert.equal(calls.at(-1), `go ${at(REC.key)}`);
});

test("Cancel stays put, unless another source already lists the app", async () => {
  const none = rig();
  assert.equal(await openSharedApp(LINK, none.deps), null);
  assert.deepEqual(none.calls, [`add ${URL_}`]);
  const other = rig({ has: true });
  assert.deepEqual(await openSharedApp(LINK, other.deps), appPageRoute("com.x.y", null));
  assert.deepEqual(other.calls, [`add ${URL_}`, `go ${format(appPageRoute("com.x.y", null))}`]);
});

test("B680a: an unreadable source on the site opens the page from the link's own words, and never calls add", async () => {
  const { calls, deps } = rig();
  const link = { ...LINK, name: "Fast", icon: "https://i.example/i.png" };
  deps.read = async () => null;
  deps.fallback = async (l) => { calls.push(`fallback ${l.name}`); return { key: "alt:https://a.example/apps.json" }; };
  assert.deepEqual(await openSharedApp(link, deps), appPageRoute("com.x.y", `alt:${URL_}`));
  assert.deepEqual(calls, ["fallback Fast", `go ${at(`alt:${URL_}`)}`]);
});

test("B680a: with no fallback (the app) an unreadable source is still offered", async () => {
  const { calls, deps } = rig();
  deps.read = async () => null;
  await openSharedApp(LINK, deps);
  assert.deepEqual(calls, [`add ${URL_}`]);
});
