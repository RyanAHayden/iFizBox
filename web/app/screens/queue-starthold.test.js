// B807b: from the tap on a Confirm sheet's Confirm until the progress page is up (or the start stopped or failed), the
// page under the sheet takes no touch taps; alerts and sheets the start opens still do. Each sheet's Confirm runs once.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, withDocument, tick } from "../nav/fakedom.test-helper.js";
import { openAppConfirm, openConfirm, initQueue, runJailbreakApps } from "./queue.js";
import { openProgress } from "../nav/progress.js";
import { showAlert } from "../nav/alert.js";
import { createAppQueue } from "../core/appqueue.js";
import { installQueue } from "../queue.js";
import { getBackend } from "../backend.js";
import { catalog } from "../catalog.js";
import { parseSimulation } from "../core/queue.js";

// A page whose window sees every tap first (capture), whose animations end only when the test says, and with a
// Modify button on the page under the sheets (in #navbar).
function page() {
  const doc = fakeDocument();
  const win = {};
  doc.defaultView = {
    addEventListener(t, f) { (win[t] ??= []).push(f); },
    removeEventListener(t, f) { win[t] = (win[t] ?? []).filter((g) => g !== f); },
  };
  const anims = [];
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const n = create(tag);
    n.animate = () => {
      let ok;
      const finished = new Promise((a) => { ok = a; });
      const a = { finished, end: () => ok(), cancel: () => {} };
      anims.push(a);
      return a;
    };
    return n;
  };
  const send = (type, target) => {
    let stopped = false;
    const e = { type, target, detail: 1, pointerType: "touch", isPrimary: true, preventDefault() {}, stopPropagation() {},
      stopImmediatePropagation() { stopped = true; } };
    for (const f of win[type] ?? []) f(e);
    return !stopped;
  };
  const tap = async (node) => { send("pointerdown", node); if (send("click", node)) await node.fire("click"); };
  const settle = async () => { for (let i = 0; i < 6; i++) { for (const a of anims.splice(0)) a.end(); await tick(); } };
  const navbar = doc.createElement("header");
  navbar.id = "navbar";
  const modify = doc.createElement("button");
  let hits = 0;
  modify.addEventListener("click", () => hits++);
  navbar.append(modify);
  doc.body.append(navbar);
  const find = (e, pred) => (pred(e) ? e : e.children.map((c) => find(c, pred)).find(Boolean) ?? null);
  const confirm = () => find(doc.body, (e) => e.tagName === "BUTTON" && e.textContent === "Confirm");
  return { doc, tap, settle, modify, hits: () => hits, confirm, find };
}

const on = (fn) => () => { const p = page(); return withDocument(() => fn(p), p.doc); };
const queued = () => { const q = createAppQueue(); q.add({ id: "com.x.a", name: "A", url: "https://s/a.ipa", size: 1 }); return q; };

// The app Confirm sheet with a start that the test ends (`end.ok` / `end.fail`), Confirm tapped.
async function started(p) {
  const end = {};
  let runs = 0;
  openAppConfirm(queued(), { run: () => { runs++; return new Promise((ok, fail) => Object.assign(end, { ok, fail })); } });
  await p.settle();
  const ok = p.confirm();
  await p.tap(ok);
  return { end, ok, runs: () => runs };
}

test("app Confirm: the page takes no taps during the close, nor during a slow start", on(async (p) => {
  const s = await started(p);
  await p.tap(p.modify);
  assert.equal(p.hits(), 0, "while the sheet slides away");
  await p.settle();
  await p.tap(p.modify);
  assert.equal(p.hits(), 0, "while the start is slow");
  s.end.ok(null); // cancelled: a walkthrough opened, an alert's Cancel
  await p.settle();
  await p.tap(p.modify);
  assert.equal(p.hits(), 1, "a cancelled start gives the page back");
}));

test("app Confirm: a start that fails gives the page back", on(async (p) => {
  const s = await started(p);
  await p.settle();
  // The failure stays unhandled, as in the app (core/applog.js logs it): taken off the test runner while it happens.
  const theirs = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  const seen = [];
  process.on("unhandledRejection", (e) => seen.push(e.message));
  try {
    s.end.fail(new Error("no start"));
    await p.settle();
  } finally {
    process.removeAllListeners("unhandledRejection");
    for (const f of theirs) process.on("unhandledRejection", f);
  }
  assert.deepEqual(seen, ["no start"]);
  await p.tap(p.modify);
  assert.equal(p.hits(), 1);
}));

test("app Confirm: the progress page coming up gives the page back", on(async (p) => {
  const s = await started(p);
  await p.settle();
  const progress = openProgress();
  await p.settle();
  await p.tap(p.modify);
  assert.equal(p.hits(), 1);
  progress.close();
  s.end.ok({ ok: true });
  await p.settle();
}));

test("app Confirm: an alert the start opens takes its tap", on(async (p) => {
  const s = await started(p);
  await p.settle();
  const answer = showAlert({ title: "Known Malware", buttons: ["Cancel", "Install"] });
  await p.settle();
  await p.tap(p.find(p.doc.body, (e) => e.tagName === "BUTTON" && e.textContent === "Install"));
  assert.equal((await answer).index, 1);
  s.end.ok(null);
  await p.settle();
}));

test("app Confirm runs once", on(async (p) => {
  const s = await started(p);
  await s.ok.fire("click"); // a second one that no hold drops: a keyboard's, a mouse's
  await p.settle();
  assert.equal(s.runs(), 1);
  s.end.ok(null);
  await p.settle();
}));

test("a Confirm the start opens (AppSync Unified's), closed unconfirmed, leaves the page usable", on(async (p) => {
  const backend = getBackend();
  const saved = { queueInfo: catalog.queueInfo, history: catalog.history };
  Object.assign(catalog, { queueInfo: async () => ({}), history: async () => null });
  backend.simulate = () => new Promise(() => {});
  try {
    await started(p); // a start that never ends: it waits for that sheet's run
    await p.settle();
    installQueue.add({ op: "install", id: "com.x.appsync" }, { quiet: true });
    openConfirm();
    await p.settle();
    p.tap(p.find(p.doc.body, (e) => e.tagName === "BUTTON" && e.textContent === "Close")); // settles as it slides out
    await p.settle();
    await p.tap(p.modify);
    assert.equal(p.hits(), 1);
  } finally {
    installQueue.clearAll();
    Object.assign(catalog, saved);
    delete backend.simulate;
  }
}));

test("jailbreak apps: held again after AppSync's step, until the apps' page is up", on(async (p) => {
  const queue = queued();
  let end;
  const done = runJailbreakApps(queue.list(), { queue, safety: async () => true, lanes: {}, finish: () => null,
    prepare: async () => { openProgress().close(); return {}; }, // AppSync Unified's run: its page came and went
    run: () => new Promise((ok) => { end = ok; }) });
  for (let i = 0; i < 20 && !end; i++) await p.settle();
  await p.tap(p.modify);
  assert.equal(p.hits(), 0);
  end(null);
  await done;
  await p.tap(p.modify);
  assert.equal(p.hits(), 1);
}));

test("package Confirm: no taps until the run's page is up, and it runs once", on(async (p) => {
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  const saved = { queueInfo: catalog.queueInfo, runInfo: catalog.runInfo, history: catalog.history };
  const backend = getBackend();
  let go, asked = 0, slow = false;
  Object.assign(catalog, { history: async () => null, runInfo: async () => ({}),
    // Once confirmed, the names asked before the run's page opens don't come until the test says.
    queueInfo: () => (slow ? new Promise((r) => { asked++; go ??= r; }) : Promise.resolve({})) });
  backend.simulate = async () => ({ ok: true, code: 0, plan: parseSimulation("Inst com.x.good (1.0 Repo [iphoneos-arm64])\n"), output: "" });
  backend.queueFetch = async () => { throw new Error("no network"); };
  backend.queueInstall = async () => ({ code: 1, stdout: "", stderr: "E: no" });
  try {
    initQueue({});
    installQueue.add({ op: "install", id: "com.x.good" }, { quiet: true });
    openConfirm();
    await p.settle();
    const ok = p.confirm();
    slow = true;
    await p.tap(ok);
    await ok.fire("click");
    await p.tap(p.modify);
    assert.equal(p.hits(), 0, "while the sheet slides away");
    await p.settle();
    await p.tap(p.modify);
    assert.equal(p.hits(), 0, "while the run gets ready");
    assert.equal(asked, 1, "one run");
    slow = false;
    go({});
    await p.settle();
    assert.ok(p.find(p.doc.body, (e) => e._cls.has("progress-page")), "the run's page is up");
    await p.tap(p.modify);
    assert.equal(p.hits(), 1);
    p.find(p.doc.body, (e) => e.tagName === "BUTTON" && e.textContent === "Close" && !e.hidden)?.fire("click");
    await p.settle();
  } finally {
    installQueue.clearAll();
    Object.assign(catalog, saved);
    for (const k of ["simulate", "queueFetch", "queueInstall"]) delete backend[k];
    globalThis.requestAnimationFrame = raf;
  }
}));
