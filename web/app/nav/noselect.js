// B631: iOS's text selection must never show outside text fields. CSS (user-select:none on body) misses WKWebView
// cases (a hold after a double tap, a hold while a selection exists), so a guard refuses selectstart on anything that
// is not selectable text, and clears any range selection that still gets through.
export function selectable(el) {
  const node = el && el.nodeType === 3 ? el.parentElement : el;
  if (!node || !node.closest) return false;
  if (node.closest("input, textarea, [contenteditable=true], [contenteditable='']")) return true;
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(node) : null;
  const v = cs && (cs.webkitUserSelect || cs.userSelect);
  return v === "text" || v === "all";
}

export function stray(sel, active) {
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
  if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) return false;
  return !selectable(sel.anchorNode) || !selectable(sel.focusNode);
}

export function installNoSelect(doc = document) {
  doc.addEventListener("selectstart", (e) => { if (!selectable(e.target)) e.preventDefault(); }, true);
  doc.addEventListener("selectionchange", () => {
    const sel = doc.getSelection && doc.getSelection();
    if (stray(sel, doc.activeElement)) sel.removeAllRanges();
  });
}
