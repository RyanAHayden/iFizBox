// B807a: while a sheet, action sheet or alert slides in or out, a touch click reaches nothing, neither what is
// moving nor the page behind (nav/tapguard.js holdTaps), as UIKit ignores touches during a transition.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, withDocument, tick } from "./fakedom.test-helper.js";
import { showSheet } from "./sheet.js";
import { showActionSheet } from "./actionsheet.js";
import { showAlert } from "./alert.js";
import { openProgress } from "./progress.js";
import { showShareSheet } from "./sharesheet.js";
import { signFirstSheet } from "../signing-sheet.js";
import { tapsHeld } from "./tapguard.js";
import { readFileSync } from "node:fs";

// A page whose window sees every tap first (capture), and whose animations end only when the test says.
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
      let ok, no;
      const finished = new Promise((a, b) => { ok = a; no = b; });
      finished.catch(() => {});
      const a = { finished, end: () => ok(), cancel: () => no(new Error("cancelled")) };
      anims.push(a);
      return a;
    };
    return n;
  };
  const send = (type, more) => {
    let stopped = false;
    const e = { type, detail: 1, pointerType: "touch", isPrimary: true, preventDefault() {}, stopPropagation() {},
      stopImmediatePropagation() { stopped = true; }, ...more };
    for (const f of win[type] ?? []) f(e);
    return !stopped;
  };
  const down = (more) => send("pointerdown", more);
  const click = async (node, more) => { if (send("click", more)) await node.fire("click"); };
  const tap = async (node, more) => { down(more); await click(node, more); };
  const settle = async (how = "end") => { for (const a of anims.splice(0)) a[how](); await tick(); };
  // A button on the page behind.
  const behind = doc.createElement("button");
  let hits = 0;
  behind.addEventListener("click", () => hits++);
  doc.body.append(behind);
  return { doc, anims, down, click, tap, settle, behind, hits: () => hits };
}

const on = (fn) => () => { const p = page(); return withDocument(() => fn(p), p.doc); };
const button = (doc) => { const b = doc.createElement("button"); let n = 0; b.addEventListener("click", () => n++); return { b, n: () => n }; };

test("a sheet sliding in: a second tap reaches neither its button nor the page behind; the next one works", on(async (p) => {
  const confirm = button(p.doc);
  showSheet({ title: "Confirm", right: confirm.b });
  await p.tap(confirm.b);
  await p.tap(p.behind);
  assert.deepEqual([confirm.n(), p.hits()], [0, 0]);
  await p.settle();
  await p.tap(confirm.b);
  assert.equal(confirm.n(), 1);
}));

test("a sheet sliding out: nothing behind takes the tap until it is gone", on(async (p) => {
  const close = showSheet({ title: "Confirm" });
  await p.settle();
  close();
  await p.tap(p.behind);
  assert.equal(p.hits(), 0);
  await p.settle();
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));

test("a finger that went down during the slide never clicks, even lifting after it ended", on(async (p) => {
  showSheet({ title: "Confirm" });
  p.down();
  await p.settle();
  await p.click(p.behind);
  assert.equal(p.hits(), 0);
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));

test("keyboard, scripted and mouse clicks still run during the slide", on(async (p) => {
  showSheet({ title: "Confirm" });
  await p.click(p.behind, { detail: 0 });
  await p.tap(p.behind, { pointerType: "mouse" });
  assert.equal(p.hits(), 2);
  await p.settle();
}));

test("a cancelled animation frees the page", on(async (p) => {
  showSheet({ title: "Confirm" });
  await p.settle("cancel");
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));

test("an animation that never ends frees the page too", on(async (p) => {
  showSheet({ title: "Confirm" });
  await p.tap(p.behind);
  assert.equal(p.hits(), 0);
  await new Promise((r) => setTimeout(r, 900));
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));

test("the progress page's slide-in, hide and show", on(async (p) => {
  const run = openProgress({ title: "Running" });
  const through = async () => { const n = p.hits(); await p.tap(p.behind); return p.hits() - n; };
  for (const move of [() => {}, () => run.hide(), () => run.show()]) {
    move();
    assert.equal(await through(), 0);
    await p.settle();
    assert.equal(await through(), 1);
  }
  run.hide();
  run.show(); // shown again before the hide ended
  assert.equal(await through(), 0);
  await p.settle();
  assert.equal(await through(), 1);
}));

test("an action sheet sliding in and out", on(async (p) => {
  let answer;
  showActionSheet({ buttons: ["Install"] }).then((i) => { answer = i; });
  const sheet = p.doc.body.querySelector(".action-sheet");
  const [install, cancel] = [sheet.querySelector(".action-list").children[0], sheet.querySelector(".cancel")];
  await p.tap(install);
  await p.tap(p.behind);
  assert.deepEqual([answer, p.hits()], [undefined, 0]);
  await p.settle();
  await p.tap(cancel);
  await p.tap(p.behind);
  assert.deepEqual([answer, p.hits()], [-1, 0]);
  await p.settle();
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));

test("the share sheet and the signing picker sliding in and out", on(async (p) => {
  const through = async () => { const n = p.hits(); await p.tap(p.behind); return p.hits() - n; };
  const share = () => showShareSheet({ items: [{ label: "Copy Link" }] });
  for (const [open, cls] of [[share, ".share-cancel"], [() => signFirstSheet({}, { doc: p.doc }), ".cancel"]]) {
    open();
    const scrim = p.doc.body.children.at(-1);
    assert.equal(await through(), 0);
    await p.settle();
    await p.tap(scrim.querySelector(cls));
    assert.equal(await through(), 0);
    await p.settle();
    assert.equal(await through(), 1);
  }
}));

test("tapsHeld: what the native glass bars' taps ask, as their click() is a scripted one", on(async (p) => {
  assert.equal(tapsHeld(p.doc), false);
  showSheet({ title: "Confirm" });
  assert.equal(tapsHeld(p.doc), true);
  await p.settle();
  assert.equal(tapsHeld(p.doc), false);
  const glass = readFileSync(new URL("./glass.js", import.meta.url), "utf8");
  assert.match(glass, /if \(!tapsHeld\(doc, el\)\) el\?\.click\?\.\(\);/);
}));

test("a CSS alert popping in and fading out", on(async (p) => {
  let answer;
  showAlert({ buttons: ["Cancel", "Install"] }).then((r) => { answer = r.index; });
  const [, install] = p.doc.body.querySelector(".alert-buttons").children;
  await p.tap(install);
  await p.tap(p.behind);
  assert.deepEqual([answer, p.hits()], [undefined, 0]);
  await p.settle();
  await p.tap(install);
  await p.tap(p.behind);
  assert.deepEqual([answer, p.hits()], [1, 0]);
  await p.settle();
  await p.tap(p.behind);
  assert.equal(p.hits(), 1);
}));
