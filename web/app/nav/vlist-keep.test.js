// F618: rows a filter takes away while the list is on screen: the first row in view stays put, rows that stay keep
// their node, and nothing is bound again for them.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { createVList } from "./vlist.js";

function node() {
  return { offsetTop: 0, children: [], style: {}, dataset: {}, hidden: false, textContent: "", className: "",
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    append(...n) { this.children.push(...n); }, setAttribute() {}, remove() {}, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ top: 0, height: 0 }), moved: [], animate(frames) { this.moved.push(frames); } };
}

function setup(t, n) {
  const saved = ["document", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].map((k) => [k, globalThis[k]]);
  t.after(() => { for (const [k, v] of saved) globalThis[k] = v; });
  globalThis.document = { createElement: node };
  globalThis.getComputedStyle = () => ({ paddingTop: "0px" });
  globalThis.requestAnimationFrame = (f) => { f(); return 0; };
  globalThis.cancelAnimationFrame = () => {};
  const scroller = Object.assign(node(), { scrollTop: 0, clientHeight: 600 });
  const bound = [];
  const items = Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));
  const list = createVList(scroller, { items, rowHeight: 50, createRow: node, bindRow: (el, item) => { el.id = item.id; bound.push(item.id); } });
  const row = (id) => list.el.children.find((x) => x.id === id && !x.hidden);
  return { list, items, scroller, bound, row };
}

test("keepItems scrolled down: rows gone above leave the row in view where it was", (t) => {
  const s = setup(t, 100);
  s.scroller.scrollTop = 2000; // r40 at the top
  s.list.setItems(s.items);
  const r40 = s.row("r40");
  s.bound.length = 0;
  s.list.keepItems(s.items.filter((_, i) => i !== 3 && i !== 7));
  assert.equal(s.scroller.scrollTop, 1900);
  assert.equal(s.row("r40"), r40);
  assert.equal(r40.style.transform, "translateY(1900px)");
  assert.ok(!s.bound.includes("r40"), "not bound again");
  assert.equal(s.list.size, 98);
});

test("keepItems at the top: the rows under a gone one slide up into its place", (t) => {
  const s = setup(t, 8);
  const r2 = s.row("r2");
  s.list.keepItems(s.items.filter((_, i) => i !== 1));
  assert.equal(s.scroller.scrollTop, 0);
  assert.equal(s.row("r1"), undefined);
  assert.equal(r2.style.transform, "translateY(50px)");
  assert.deepEqual(r2.moved.at(-1), [{ transform: "translateY(100px)" }, { transform: "translateY(50px)" }]);
  assert.deepEqual(s.row("r0").moved, []);
});

test("F628: keepItems with the same rows read again binds them again, without moving them", (t) => {
  const s = setup(t, 8);
  const r2 = s.row("r2");
  s.bound.length = 0;
  s.list.keepItems(s.items.map((it) => ({ ...it, tvos: true })));
  assert.equal(s.row("r2"), r2);
  assert.ok(s.bound.includes("r2"));
  assert.deepEqual(r2.moved, []);
});

test("keepItems over two items with one id leaves no row behind on screen", (t) => {
  const s = setup(t, 4);
  const twice = [s.items[0], s.items[1], { ...s.items[1] }, s.items[2]];
  s.list.setItems(twice);
  s.list.keepItems([s.items[0], s.items[1], s.items[3]]);
  const shown = s.list.el.children.filter((x) => !x.hidden && /^r/.test(x.id ?? ""));
  assert.deepEqual(shown.map((x) => x.id).sort(), ["r0", "r1", "r3"]);
});

test("keepItems on a list not shown waits until it is", (t) => {
  const s = setup(t, 8);
  s.scroller.clientHeight = 0;
  s.list.keepItems(s.items.slice(1));
  assert.equal(s.list.size, 8);
});
