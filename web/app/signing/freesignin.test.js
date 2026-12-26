// B735: the sign-in sheet an install waits behind (signing/freesignin.js).
import test from "node:test";
import assert from "node:assert/strict";
import { openSignIn } from "./freesignin.js";

globalThis.document = { createElement: () => ({ append() {}, addEventListener(type, f) { this[type] = f; } }) };

function fakes(t) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = { done: false, closed: 0, block: null };
  f.free = { FREE_PAGE_TITLE: "Free Apple ID", freeRouteBlock: (o) => { f.block = o; return {}; }, freeSetupDone: () => f.done };
  f.sheet = (o) => { f.opened = o; return () => { f.closed += 1; }; };
  f.open = () => openSignIn({ native: { call: async () => ({}) }, sheet: f.sheet, free: f.free, every: 100 });
  return f;
}

test("the sheet shows the sign-in form and goes once setup is done, answering true", async (t) => {
  const f = fakes(t);
  let answer = null;
  const open = f.open().then((ok) => { answer = ok; });
  await new Promise((ok) => setImmediate(ok));
  assert.equal(f.block.signIn, true);
  assert.equal(f.opened.title, "Free Apple ID");
  t.mock.timers.tick(100);
  assert.deepEqual([answer, f.closed], [null, 0]);
  f.done = true;
  t.mock.timers.tick(100);
  await open;
  assert.deepEqual([answer, f.closed], [true, 1]);
});

test("Cancel closes the sheet and answers false, once", async (t) => {
  const f = fakes(t);
  const open = f.open();
  await new Promise((ok) => setImmediate(ok));
  f.opened.left.click();
  f.done = true;
  t.mock.timers.tick(200);
  assert.equal(await open, false);
  assert.equal(f.closed, 1);
});
