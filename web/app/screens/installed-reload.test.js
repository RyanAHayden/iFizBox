// B281: an install from an ifizbox://install link (or another sideloader's IPA link) writes no Installed record, so
// when its run ends incoming.js has Installed load the signed records again (reloadSigned): every live apps list
// loads again and every app page still on screen draws again.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as screen from "./installed.js";
import { apps, appRecord, APP_STORE_FAILED } from "../core/installed.js";
import { handleIncoming } from "../incoming.js";
import { fakeDocument, fakeIndexedDB, fakeNative } from "../fakes.test-helper.js";

const { reloadSigned, openAppPage } = screen;

const LINK = "ifizbox://install?url=" + encodeURIComponent("https://e.example/probe.ipa") + "&name=Probe";
const yes = async () => ({ index: 1 });

// ---- B745: Installed when its records can't be read for a moment (just back from the background) ------------------
// One apps page over a database that refuses every transaction while `db.broken`, as a closing connection does.
const db = { broken: false };
const real = fakeIndexedDB();
const breakable = {
  open(name, version) {
    const req = {};
    const inner = real.open(name, version);
    inner.onupgradeneeded = () => { req.result = inner.result; req.onupgradeneeded?.(); };
    inner.onsuccess = () => {
      const d = inner.result;
      req.result = { objectStoreNames: d.objectStoreNames, createObjectStore: (...a) => d.createObjectStore(...a), close() {},
        transaction(n, mode) {
          if (db.broken) throw Object.assign(new Error("closing"), { name: "InvalidStateError" });
          return d.transaction(n, mode);
        } };
      req.onsuccess?.();
    };
    return req;
  },
};
globalThis.indexedDB = breakable;
globalThis.document = fakeDocument();
document.visibilityState = "visible";
screen.RELOAD_WAITS?.splice(0, Infinity, 10, 20);

async function until(ok, ms = 8000) {
  for (const end = Date.now() + ms; !ok();) {
    if (Date.now() > end) assert.fail("timed out: " + document.body.textContent);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const page = () => {
  globalThis.ifizboxNative = fakeNative();
  document.body.replaceChildren();
  const body = document.createElement("div");
  document.body.append(body);
  screen.render(body, { tab: "installed", path: [] }, {});
  return body;
};
const record = async (id, name) => (await apps()).put(appRecord({ id, name, version: "1.0" }));

test("B745: a reload that fails keeps the list shown, with no message, and loads once the app is in front again", async () => {
  await record("com.a", "Comeover");
  const body = page();
  await until(() => body.textContent.includes("Comeover"));
  await record("com.b", "Lumen");
  db.broken = true;
  reloadSigned({});
  await sleep(2500); // past every quiet retry
  assert.ok(body.textContent.includes("Comeover"), "the list is still there");
  assert.ok(!body.textContent.includes(APP_STORE_FAILED), "no message above it");
  db.broken = false;
  for (const f of document.listeners.visibilitychange ?? []) f();
  await until(() => body.textContent.includes("Lumen"));
});

test("B745: with nothing shown it retries quietly, then says so with a Try Again button that works", async () => {
  db.broken = true;
  const body = page();
  await sleep(100);
  assert.ok(!body.textContent.includes(APP_STORE_FAILED), "quiet at first");
  await until(() => body.textContent.includes(APP_STORE_FAILED));
  const again = body.querySelectorAll("button").find((b) => b.textContent === "Try Again");
  assert.ok(again, "a Try Again button");
  const tap = again.click(); // still broken: the tap must show it is loading
  assert.ok(!body.textContent.includes(APP_STORE_FAILED), "the message gives way to the skeleton");
  await tap;
  db.broken = false;
  await until(() => body.textContent.includes("Comeover"));
  assert.ok(!body.textContent.includes(APP_STORE_FAILED));
});

test("B745: a first load that fails only for a moment shows the list, never the message", async () => {
  db.broken = true;
  const body = page();
  await sleep(850); // past the store's own retries
  db.broken = false;
  await until(() => body.textContent.includes("Comeover"));
  assert.ok(!body.textContent.includes(APP_STORE_FAILED));
});

test("B281: the link's Install runs, then Installed reloads", async () => {
  const order = [];
  const install = async () => { order.push("install"); return true; };
  const reload = async () => { order.push("reload"); };
  assert.equal(await handleIncoming(LINK, { alert: yes, install, open: () => {}, reload }), "install");
  assert.deepEqual(order, ["install", "reload"]);
});

test("B281: a run that fails or throws still reloads; Cancel doesn't", async () => {
  let n = 0;
  const reload = async () => { n++; };
  await handleIncoming(LINK, { alert: yes, install: async () => false, open: () => {}, reload });
  await assert.rejects(handleIncoming(LINK, { alert: yes, install: async () => { throw new Error("boom"); }, open: () => {}, reload }));
  await handleIncoming(LINK, { alert: async () => ({ index: 0 }), install: async () => assert.fail("installed"), open: () => {}, reload });
  assert.equal(n, 2);
});

test("B281: another sideloader's IPA link reloads too", async () => {
  let n = 0;
  const r = await handleIncoming("feather://install/https://cdn.example.com/My.ipa", { alert: yes, on: () => true, open: () => {},
    install: async () => true, reload: async () => { n++; } });
  assert.equal(r, "other-install");
  assert.equal(n, 1);
});

test("B281: a reload that fails doesn't fail the link", async () => {
  const r = await handleIncoming(LINK, { alert: yes, install: async () => true, open: () => {}, reload: async () => { throw new Error("no page"); } });
  assert.equal(r, "install");
});

test("B281: reloadSigned loads the lists and draws every app page still on screen again, quietly", () => {
  const route = { tab: "installed", path: ["app:com.example.probe"] };
  const live = { isConnected: true };
  const gone = { isConnected: true };
  openAppPage(live, route, "ctx");
  openAppPage(gone, route);
  gone.isConnected = false; // popped
  let loads = 0;
  const drawn = [];
  const n = reloadSigned({ load: () => { loads++; }, draw: (body, r, ctx, opts) => drawn.push([body, r, ctx, opts]) });
  assert.equal(loads, 1);
  assert.equal(n, 1);
  assert.deepEqual(drawn, [[live, route, "ctx", { quiet: true }]]);
});
