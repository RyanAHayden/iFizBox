// B827: the Sources page when the list can't be read: a list already shown stays; with none, the message and a
// Try Again that works.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fakes from "../fakes.test-helper.js";

Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fakes.memStorage({ "ifizbox.device": "none" }) });
globalThis.document = fakes.fakeDocument();
// as sources.test.js: the nodes pull to refresh looks up in its innerHTML
const create = document.createElement;
document.createElement = (tag) => {
  const node = create(tag);
  Object.defineProperty(node, "innerHTML", { configurable: true, set(html) {
    if (!String(html).includes("pull-refresh")) return;
    const area = create("div");
    area.className = "pull-refresh";
    for (const c of ["pull-title", "pull-time"]) { const s = create("span"); s.className = c; area.append(s); }
    node.append(area);
  } });
  return node;
};
globalThis.Image = function Image() { return document.createElement("img"); }; // the rows' icons
globalThis.indexedDB = fakes.fakeIndexedDB();
globalThis.location = { hash: "#/sources" };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.fetch = async () => { throw new Error("offline"); };

const { getBackend } = await import("../backend.js");
const sources = await import("./sources.js");

const MESSAGE = "Could not read or save your sources. Try again.";
let broken = true;
getBackend().sources = async () => {
  if (broken) throw new Error(MESSAGE);
  return [{ key: "alt:https://a.example/apps.json", uri: "https://a.example/apps.json", name: "Comeover Apps", count: 3, updated: 1 }];
};
const ctx = { go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {}, rightButton: () => null };
const settle = async () => { for (let i = 0; i < 30; i++) await fakes.tick(); };
const page = fakes.fakePage();
const open = async () => { sources.render(page, { tab: "sources", path: [] }, ctx); await settle(); };
const again = () => page.querySelectorAll("button").find((b) => b.textContent === "Try Again");

test("with no storage at all: the message, and no Try Again", async () => {
  const read = getBackend().sources;
  getBackend().sources = async () => { throw Object.assign(new Error("no storage here"), { name: "SecurityError" }); };
  await open();
  assert.match(page.textContent, /no storage here/);
  assert.equal(again(), undefined);
  getBackend().sources = read;
});

test("with nothing shown a failed read says so, with a Try Again that works", async () => {
  await open();
  assert.match(page.textContent, new RegExp(MESSAGE));
  assert.ok(again(), "a Try Again button");
  await again().click();
  await settle();
  assert.match(page.textContent, new RegExp(MESSAGE), "still failing: still said");
  broken = false;
  await again().click();
  await settle();
  assert.match(page.textContent, /Comeover Apps/);
  assert.doesNotMatch(page.textContent, new RegExp(MESSAGE));
});

test("a failed read with a list shown keeps the list", async () => {
  broken = true;
  await open();
  assert.match(page.textContent, /Comeover Apps/);
  assert.doesNotMatch(page.textContent, new RegExp(MESSAGE));
});
