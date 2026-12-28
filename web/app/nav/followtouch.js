// A touch's events always go to the element it started on. A redraw that takes that element out of the page stops them
// reaching `root` (where the gesture listens), so the element is listened to as well. Its handlers run only while root
// can't hear the event, so nothing is handled twice.
// followTouch(e.target, root, { touchmove, touchend, touchcancel }) -> stop(), which takes them off again.
export function followTouch(target, root, handlers, opts = { passive: true }) {
  const on = Object.entries(handlers).map(([type, f]) => [type, (e) => { if (!e.composedPath().includes(root)) f(e); }]);
  for (const [type, f] of on) target?.addEventListener?.(type, f, opts);
  return () => { for (const [type, f] of on) target?.removeEventListener?.(type, f, opts); };
}
