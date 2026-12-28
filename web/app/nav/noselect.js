// B631: iOS's text selection must never show outside text fields. CSS (user-select:none on body) misses WKWebView
// cases (a hold after a double tap, a hold while a selection exists), so a guard refuses selectstart on anything that
// is not selectable text, and clears any range selection that still gets through.
export function selectable(el) {
  const node = el && el.nodeType === 3 ? el.parentElement : el;
  if (!node || !node.closest) return false;
  if (node.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, [contenteditable=true], [contenteditable='']")) return true;
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(node) : null;
  const v = cs && (cs.webkitUserSelect || cs.userSelect);
  return v === "text" || v === "all";
}

export function stray(sel, active) {
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
  if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) return false;
  return !selectable(sel.anchorNode) || !selectable(sel.focusNode);
}

// B748: neither CSS nor selectstart stops iOS's magnifier on a tap followed by a hold: it comes up over a tab or a
// row, selects the nearest selectable text (however far) and offers Copy / Open Link. In the app the shell therefore
// switches the web view's text gestures off (Bridge.swift text.gestures) except while the finger is on a field or on
// text meant to be selected; they begin only once a hold is under way, so switching at touchstart is in time. A field
// focused from script has them too.
function textGestures(doc, shell) {
  let on = false;
  const send = () => shell.postMessage({ method: "text.gestures", params: { on } })?.catch?.(() => {}); // older shell
  const set = (v) => { if (v !== on) { on = v; send(); } };
  send();
  doc.addEventListener("touchstart", (e) => set(selectable(e.target)), { capture: true, passive: true });
  doc.addEventListener("focusin", (e) => { if (selectable(e.target)) set(true); }, true);
}

const appShell = () => (globalThis.ifizboxApp ? globalThis.webkit?.messageHandlers?.ifizbox : null);

export function installNoSelect(doc = document, shell = appShell()) {
  if (shell) textGestures(doc, shell);
  doc.addEventListener("selectstart", (e) => { if (!selectable(e.target)) e.preventDefault(); }, true);
  doc.addEventListener("selectionchange", () => {
    const sel = doc.getSelection && doc.getSelection();
    if (stray(sel, doc.activeElement)) sel.removeAllRanges();
  });
}
