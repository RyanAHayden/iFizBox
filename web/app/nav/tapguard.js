// B48: a click that ends a drag or a scroll is not a tap. iOS can still send click after a short drag (the tap
// recogniser allows more movement than the pan's start), or after the pane scrolled under a resting finger, and a
// scroll that started on Install then installed the app (user 2026-11-18). This follows each touch from its
// pointerdown: how far it moved, whether anything scrolled while it was down, whether iOS cancelled it. Install and
// destructive actions wrap their handler in guarded(), which drops a click that ends such a gesture.
//
//   row.onClick = guarded(() => install())   // ignores the click when the touch moved > MOVE px, scrolled or was cancelled
//   tapGuard().endsDrag(clickEvent)          // the same test, for a handler of your own
//
// A click with no touch behind it (keyboard, el.click(): detail 0, or a call with no event) always runs.

export const MOVE = 10;     // px a tap may wander, as longPress's
const STALE = 1000;         // ms after the lift that the gesture still speaks for a click

export function createTapGuard(doc, { now = () => (globalThis.performance ?? Date).now() } = {}) {
  let g = null; // { id, x, y, moved, scrolled, cancelled, down, upAt }
  const opts = { capture: true, passive: true };
  const moveTo = (x, y) => { if (g && Number.isFinite(x) && Number.isFinite(y)) g.moved = Math.max(g.moved, Math.hypot(x - g.x, y - g.y)); };
  const on = {
    pointerdown(e) {
      if (e.isPrimary === false) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, scrolled: false, cancelled: false, down: true, upAt: 0 };
    },
    pointermove(e) { if (g?.down && e.pointerId === g.id) moveTo(e.clientX, e.clientY); },
    // iOS stops pointermove once it pans; the touch's own moves still come.
    touchmove(e) { const t = e.touches?.[0]; if (g?.down && t) moveTo(t.clientX, t.clientY); },
    pointerup(e) { if (g?.down && e.pointerId === g.id) { moveTo(e.clientX, e.clientY); g.down = false; g.upAt = now(); } },
    pointercancel(e) { if (g?.down && e.pointerId === g.id) { g.cancelled = true; g.down = false; g.upAt = now(); } },
    // Any pane: the page body, a data-scroller, the screenshot strip. Only while the finger is down.
    scroll() { if (g?.down) g.scrolled = true; },
  };
  for (const [t, f] of Object.entries(on)) doc.addEventListener(t, f, opts);
  return {
    endsDrag(e) {
      if (!e || e.detail === 0 || !g) return false;
      if (!g.down && now() - g.upAt > STALE) return false;
      return g.cancelled || g.scrolled || g.moved > MOVE;
    },
    destroy() { for (const [t, f] of Object.entries(on)) doc.removeEventListener(t, f, opts); },
  };
}

let shared = null;
export function tapGuard(doc = globalThis.document) {
  if (!shared && doc?.addEventListener) shared = createTapGuard(doc);
  return shared;
}

// `fn` as a click handler that ignores a click ending a drag or scroll. The guard starts listening now (when the row
// is built), so it has seen the touch by the time the click comes.
export function guarded(fn, guard = tapGuard()) {
  return function (e, ...rest) {
    if (guard?.endsDrag(e)) { e.preventDefault?.(); e.stopPropagation?.(); return undefined; }
    return fn.call(this, e, ...rest);
  };
}

// B466: a drag is never a tap, for every click on the page, as UIKit. A touch that moved past MOVE, scrolled the
// list under it, was cancelled, or went down while that list was still gliding (a momentum scroll: the touch only
// stops it) never clicks what it started on, even when it ends on the same row. cancelDragTaps eats such a click
// before any handler (window, capture phase); app.js also drops the pressed look the moment a touch turns into a
// drag (onDrag) and never presses during a glide (dragging()). Lives here, not in a module of its own, to keep the
// startup closure under its cap (module-graph.test.js).
//
//   const st = cancelDragTaps(document, { onDrag: () => unpress() })
//   st.dragging()          // the touch now down is a drag (or a glide-stopping touch)
//   st.endsDrag(clickEvent)
//
// Only touch and pen: a mouse click after a drag or a wheel scroll is the browser's to keep. Controls that follow the
// finger themselves and want the click that ends their own drag (a switch's knob, a banner pulled up) are left
// alone: OWN_DRAG. A click with no touch behind it (keyboard, el.click(): detail 0) always runs.
export const GLIDE_MS = 100; // a scroll event this recent under the finger means the list is still moving
export const OWN_DRAG = ".switch, [role='switch'], .banner, input, textarea, select";

const holds = (outer, node) => outer === node || outer?.nodeType === 9 || (typeof outer?.contains === "function" && outer.contains(node));

export function cancelDragTaps(doc, { win = doc?.defaultView ?? globalThis.window, now = () => (globalThis.performance ?? Date).now(), onDrag = () => {} } = {}) {
  let t = null;        // the touch: { id, x, y, target, drag, down, upAt }
  let glide = null;    // the last scroll: { target, at }
  const opts = { capture: true, passive: true };
  const mark = () => { if (t && !t.drag) { t.drag = true; onDrag(); } };
  const moveTo = (x, y) => { if (t?.down && Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x - t.x, y - t.y) > MOVE) mark(); };
  const on = {
    pointerdown(e) {
      if (e.isPrimary === false) return;
      if (e.pointerType === "mouse") { t = null; return; }
      t = { id: e.pointerId, x: e.clientX, y: e.clientY, target: e.target, drag: false, down: true, upAt: 0 };
      if (glide && now() - glide.at < GLIDE_MS && holds(glide.target, e.target)) mark();
    },
    pointermove(e) { if (t && e.pointerId === t.id) moveTo(e.clientX, e.clientY); },
    // iOS stops pointermove once it pans; the touch's own moves still come.
    // One finger only: with a second one down, touches[0] may not be the tracked touch (its own pointermove counts).
    touchmove(e) { const p = e.touches?.length === 1 ? e.touches[0] : null; if (p) moveTo(p.clientX, p.clientY); },
    pointerup(e) { if (t?.down && e.pointerId === t.id) { moveTo(e.clientX, e.clientY); t.down = false; t.upAt = now(); } },
    pointercancel(e) { if (t?.down && e.pointerId === t.id) { mark(); t.down = false; t.upAt = now(); } },
    // Only a pane holding the touch's target: a carousel elsewhere moving on its own is not this touch's scroll.
    scroll(e) {
      glide = { target: e.target, at: now() };
      if (t?.down && holds(e.target, t.target)) mark();
    },
  };
  for (const [type, f] of Object.entries(on)) doc.addEventListener(type, f, opts);
  const endsDrag = (e) => {
    if (!e || e.detail === 0 || !t?.drag) return false;
    if (!t.down && now() - t.upAt > STALE) return false;
    return !e.target?.closest?.(OWN_DRAG);
  };
  const click = (e) => { if (endsDrag(e)) { e.preventDefault(); e.stopImmediatePropagation(); } };
  const host = win?.addEventListener ? win : doc;
  host.addEventListener("click", click, true);
  return {
    dragging: () => !!(t?.down && t.drag),
    endsDrag,
    destroy() {
      for (const [type, f] of Object.entries(on)) doc.removeEventListener(type, f, opts);
      host.removeEventListener("click", click, true);
    },
  };
}

// B807a: while a sheet, action sheet or alert moves in or out, touches do nothing, as UIKit: a second quick tap
// must not reach the button sliding up, nor the page still (or already) showing around it. While a hold is on, a
// touch click anywhere is dropped (window, capture phase), and so is the click of a finger that went down during one
// and lifted after. Keyboard and scripted clicks (detail 0) and the mouse's still run. Nothing looks disabled.
//
//   const release = holdTaps({ max })   // until release() (or `max` ms, so a forgotten hold never locks the app)
//   holdWhile(element.animate(…), ms)   // while that animation runs: finished, cancelled, or `ms` and a bit
export const HOLD_MAX = 1000;
const HOLD_SLACK = 300;       // ms past its length an animation gets before it counts as never ending
const holders = new WeakMap(); // doc -> { holds, pages, mouse, during }

// B807b: what a page hold covers: the app's own page. What opens over it (alerts, sheets, menus) is on <body>.
const PAGE_IDS = new Set(["navbar", "screens", "tabbar"]);
const onPage = (n) => {
  for (; n; n = n.parentNode) if (PAGE_IDS.has(n.id) || n.classList?.contains("queue-hint")) return true;
  return false;
};

function holder(doc) {
  let s = holders.get(doc);
  if (s) return s;
  holders.set(doc, (s = { holds: 0, pages: new Set(), mouse: false, during: false }));
  const host = doc.defaultView ?? globalThis.window;
  const on = host?.addEventListener ? host : doc;
  on.addEventListener("pointerdown", (e) => {
    if (e.isPrimary === false) return;
    s.mouse = e.pointerType === "mouse";
    s.during = s.holds > 0 || (s.pages.size > 0 && onPage(e.target));
  }, { capture: true, passive: true });
  on.addEventListener("click", (e) => {
    if (e.detail === 0 || s.mouse || !(s.holds > 0 || s.during || (s.pages.size > 0 && onPage(e.target)))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  return s;
}

export function holdTaps({ doc = globalThis.document, max = HOLD_MAX } = {}) {
  if (!doc?.addEventListener) return () => {};
  const s = holder(doc);
  s.holds++;
  let held = true;
  let timer = 0;
  const release = () => {
    if (!held) return;
    held = false;
    clearTimeout(timer);
    s.holds--;
  };
  if (Number.isFinite(max)) timer = setTimeout(release, max);
  return release;
}

// B807b: from a Confirm's tap until its run's page is up (screens/queue.js), the page under it takes no taps, while
// alerts, sheets and menus the start opens do. -> release(), for a start that stopped or failed; nav/progress.js
// releasePage() lets them all go as the run's page comes up. No time limit: an alert can wait for minutes.
export function holdPage({ doc = globalThis.document } = {}) {
  if (!doc?.addEventListener) return () => {};
  const { pages } = holder(doc);
  const release = () => { pages.delete(release); };
  pages.add(release);
  return release;
}
export const releasePage = (doc = globalThis.document) => holders.get(doc)?.pages.clear();

// For a tap that doesn't come as a touch click: the native glass bars relay a finger as a scripted click (glass.js),
// on `el`.
export const tapsHeld = (doc = globalThis.document, el = null) => {
  const s = holders.get(doc);
  return !!s && (s.holds > 0 || (s.pages.size > 0 && onPage(el)));
};

export function holdWhile(animation, ms, doc) {
  if (!animation?.finished?.then) return; // no Web Animations: it jumps there, nothing to wait for
  const release = holdTaps({ doc, max: ms + HOLD_SLACK });
  animation.finished.then(release, release);
}

// B807c: a button that starts something slow takes one tap at a time: while its run goes, a second tap does nothing
// (null). It frees as soon as the run ends, fails or is cancelled; nothing is greyed.
//
//   oneAtATime(key, () => install())          // key: the button, or a string where the button is drawn again
//   oneAtATime(key, (linger) => { …; linger(ms); })   // stays taken `ms` longer: a screen still coming up
const taken = new Set();
export const tapBusy = (key) => taken.has(key);
export async function oneAtATime(key, run) {
  if (taken.has(key)) return null;
  taken.add(key);
  let ms = 0;
  try { return await run((n) => { ms = n; }); } finally {
    if (ms) setTimeout(() => taken.delete(key), ms);
    else taken.delete(key);
  }
}

// B471: the control a touch at (x, y) opens, as iOS's WebKit picks it, so the pressed look covers the same area. A
// touch on nothing clickable (a grouped table's edge, the gap between Home's tiles, the nav bar beside About) still
// clicks a control close by: WebKit (WebCore LocalFrame::qualifyingNodeAtViewportLocation) takes the element under
// the finger, climbs to the nearest one that listens for clicks (the document itself here: app.js listens there),
// then tries REACH_STEPS in order, scaled by its 15 pt search radius, and clicks the first clickable element it hits
// inside that one. So a control opens from up to 13 px below and right of it, and 4 px above and left.
//
//   reachedControl(document, x, y, PRESSABLE)   // the control, or null (nothing within reach, or another clickable first)
//
// Another clickable thing (a field, a switch, a plain link or button) under a step ends the search there: WebKit
// clicks that one. Only for touch: a mouse clicks exactly what is under it.
export const REACH = 15;
export const REACH_STEPS = [[-0.3, -0.3], [-0.6, -0.6], [0.3, 0.3], [-0.9, -0.9]];
export const CLICKABLE = "a[href], button, input, select, textarea, label, [role='button'], [role='switch'], .switch";
export function reachedControl(doc, x, y, sel) {
  const under = (px, py) => doc.elementFromPoint?.(px, py) ?? null;
  const hit = under(x, y);
  const own = hit?.closest?.(sel);
  if (own || hit?.closest?.(CLICKABLE)) return own ?? null;
  for (const [dx, dy] of REACH_STEPS) {
    const t = under(x + Math.trunc(dx * REACH), y + Math.trunc(dy * REACH)); // WebKit's IntSize truncates
    const control = t?.closest?.(sel);
    if (control) return control;
    if (t?.closest?.(CLICKABLE)) return null;
  }
  return null;
}
