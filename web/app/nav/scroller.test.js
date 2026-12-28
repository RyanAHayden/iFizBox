// B705: the scroll indicator is white on dark scrollers (the console, the dark theme), black on light ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { indicatorTone, initScroller } from "./scroller.js";

// B774: just enough DOM for initScroller: a shown indicator by the right edge, and a row under it that hears its own
// touches. `attached` false = a redraw took the row out, so nothing bubbles (or captures) to the document.
function grabbable(t) {
  const on = {};
  const el = () => {
    const classes = new Set();
    return {
      style: {}, children: [], classes,
      classList: {
        add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
        toggle: (c, v) => { if (v) classes.add(c); else classes.delete(c); },
      },
      setAttribute() {}, hasAttribute: () => false, closest: () => null,
    };
  };
  const sb = el();
  sb.getBoundingClientRect = () => ({ left: 370, right: 375, top: 50, bottom: 150 });
  const html = el();
  class Element {}
  const body = Object.assign(new Element(), el(), { isConnected: true, scrollTop: 0, scrollHeight: 2000, clientHeight: 600 });
  body.classes.add("page-body");
  const fakes = {
    Element,
    addEventListener() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    ifizboxApp: true, // haptics go to the bridge: no Safari switch to build
    webkit: { messageHandlers: { ifizbox: { postMessage() {} } } },
    document: {
      body: { append() {} }, documentElement: html, createElement: () => sb, getElementById: () => null,
      querySelectorAll: () => [], addEventListener: (type, f) => { on[type] = f; },
    },
  };
  const saved = Object.fromEntries(Object.keys(fakes).map((k) => [k, globalThis[k]]));
  Object.assign(globalThis, fakes);
  t.after(() => Object.assign(globalThis, saved));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  initScroller({ getBoundingClientRect: () => ({ top: 0, bottom: 700 }) });
  on.scroll({ target: body });
  const own = {};
  const target = {
    attached: true,
    addEventListener: (type, f) => { own[type] = f; },
    removeEventListener: (type, f) => { if (own[type] === f) delete own[type]; },
  };
  const fire = (type, y) => {
    const finger = { identifier: 1, clientX: 372, clientY: y };
    const e = { type, target, touches: type.startsWith("touchend") || type === "touchcancel" ? [] : [finger],
      cancelable: true, preventDefault() {},
      composedPath: () => (target.attached ? [target, body, globalThis.document] : [target]) };
    if (target.attached) on[type]?.(e); // the document listens in the capture phase: before the target
    own[type]?.(e);
  };
  return { fire, own, target, sb, body, html };
}

for (const stop of ["touchend", "touchcancel"]) {
  test(`B774: the touched row is redrawn away mid-grab: the scrub goes on and ${stop} still lets go`, (t) => {
    const g = grabbable(t);
    g.fire("touchstart", 80);
    t.mock.timers.tick(300);
    assert.ok(g.sb.classes.has("grab"));
    assert.equal(g.body.style.overflowY, "hidden");
    g.target.attached = false;
    g.fire("touchmove", 300);
    assert.ok(g.body.scrollTop > 0, "still scrubs");
    g.fire(stop, 300);
    assert.ok(!g.sb.classes.has("grab"));
    assert.equal(g.body.style.overflowY, "", "the list scrolls again");
    assert.deepEqual(g.own, {}, "listeners taken off");
  });
}

test("B774: redrawn away before the hold is up: lifting still calls the grab off", (t) => {
  const g = grabbable(t);
  g.fire("touchstart", 80);
  g.target.attached = false;
  g.fire("touchend", 80);
  t.mock.timers.tick(300);
  assert.ok(!g.sb.classes.has("grab"));
  assert.ok(!g.html.classes.has("bar-touch"));
  assert.deepEqual(g.own, {});
});

test("B774: a touch on the bar that turns into a scroll takes the row's listeners off", (t) => {
  const g = grabbable(t);
  g.fire("touchstart", 80);
  g.fire("touchmove", 140);
  assert.deepEqual(g.own, {});
});

const el = (inConsole) => ({ closest: (s) => (s === ".console" && inConsole ? {} : null) });
const root = (theme) => ({ getAttribute: (n) => (n === "data-theme" ? theme : null) });

test("a scroller inside the console is white, even in the light theme", () => {
  assert.equal(indicatorTone(el(true), root("light")), "white");
});

test("every scroller is white in the dark theme", () => {
  assert.equal(indicatorTone(el(false), root("dark")), "white");
});

test("a light page keeps UIScrollerIndicatorDefault", () => {
  assert.equal(indicatorTone(el(false), root("light")), "default");
  assert.equal(indicatorTone(null, root(null)), "default");
});

test("ios6.css: .white is white at 50% with no ring; the install log is a scroller we draw", () => {
  const css = readFileSync(new URL("../ios6.css", import.meta.url), "utf8");
  assert.match(css, /\.scroll-indicator\.white\s*\{[^}]*--scroll-thumb:\s*rgba\(255,255,255,\.5\)/);
  const js = readFileSync(new URL("./progress.js", import.meta.url), "utf8");
  assert.match(js, /progress-scroll"\);\s*scroll\.setAttribute\("data-scroller"/);
});
