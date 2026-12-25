// B725: icons (the idle hook) load for the rows on screen while scrolling, not only 120 ms after the last scroll event.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createVList } from "./vlist.js";

function node() {
  return { offsetTop: 0, children: [], style: {}, dataset: {}, hidden: false, textContent: "", className: "",
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    append(...n) { this.children.push(...n); }, setAttribute() {}, remove() {}, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ top: 0, height: 0 }) };
}

test("idle runs for on-screen rows during steady scrolling, once per row", (t) => {
  const keys = ["document", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"];
  const saved = keys.map((k) => [k, globalThis[k]]);
  const realNow = Date.now;
  t.after(() => { for (const [k, v] of saved) globalThis[k] = v; Date.now = realNow; });
  globalThis.document = { createElement: node };
  globalThis.getComputedStyle = () => ({ paddingTop: "0px" });
  globalThis.requestAnimationFrame = (f) => { f(); return 0; };
  globalThis.cancelAnimationFrame = () => {};
  let handler = null;
  const scroller = Object.assign(node(), { scrollTop: 0, clientHeight: 500, addEventListener(type, f) { if (type === "scroll") handler = f; } });
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
  const seen = [];
  const list = createVList(scroller, { items, rowHeight: 50, headerHeight: 20, createRow: node, bindRow() {}, idle: (n, item) => seen.push(item.id) });
  let clock = 1000;
  Date.now = () => clock;
  // steady scroll, a scroll event every 16 ms, never pausing for 120 ms
  for (let step = 1; step <= 20; step++) {
    clock += 16;
    scroller.scrollTop = step * 100;
    handler();
  }
  assert.ok(seen.length > 0, "idle called before scrolling stopped");
  const top = 2000; // scrollTop now: rows 40..49 are on screen
  assert.ok(seen.includes(40), "a row on screen got its idle call");
  assert.equal(new Set(seen).size, seen.length, "no row is fetched twice");
  assert.ok(seen.every((id) => id * 50 + 50 > 100 && id * 50 < top + 500), "only rows that were on screen");
  list.destroy();
});
