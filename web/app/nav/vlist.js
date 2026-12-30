// A virtualised plain table for long package lists (30k rows at 120 Hz): only the rows on screen, plus a margin,
// exist in the DOM. They are absolutely placed inside one tall spacer and moved by transform, so scrolling stays
// on the compositor; a scroll only re-binds the few rows that entered the window. Section headers ("A", "B", …)
// are rows too, and one copy (CSS sticky, so the compositor holds it in place) shows the current section and is
// pushed up by the next, as in UITableView. Styles: packages.css (.vlist).
//
//   const list = createVList(scroller, {
//     items,                       // [{ header: "A" } | row data], in order
//     rowHeight: 58, headerHeight: 23,
//     createRow() -> Element,      // an empty row; made once per pooled node
//     bindRow(el, item, index),    // fills a row for an item (text only: no layout reads)
//     idle(el, item),              // after scrolling stops, for the rows on screen (load icons here)
//   });
//   list.el                        // put it in the scroller
//   list.setItems(items)  list.destroy()

const OVERSCAN = 600; // px drawn above and below the window: one fast frame at 120 Hz never reaches blank space

export function createVList(scroller, { items = [], rowHeight = 58, headerHeight = 23, createRow, bindRow, idle = null }) {
  const el = document.createElement("div");
  el.className = "vlist";
  el.setAttribute("role", "list");
  const sticky = document.createElement("div");
  sticky.className = "section-header vlist-sticky";
  sticky.setAttribute("aria-hidden", "true");
  el.append(sticky);

  let tops = new Float64Array(0); // each item's y
  let headers = [];               // indexes of header items
  let total = 0;
  const live = new Map();         // item index -> node
  const rowPool = [];
  const headPool = [];
  let frame = 0;
  let idleTimer = 0;
  let viewH = 0;
  let stickyText = null;
  let stickyY = null;

  function layout(list) {
    items = list;
    tops = new Float64Array(items.length);
    headers = [];
    let y = 0;
    for (let i = 0; i < items.length; i++) {
      tops[i] = y;
      if (items[i].header != null) { headers.push(i); y += headerHeight; } else y += rowHeight;
    }
    total = y;
    el.style.height = `${total}px`;
  }

  const heightOf = (i) => (items[i].header != null ? headerHeight : rowHeight);

  // The first item whose bottom is below y.
  function indexAt(y) {
    let lo = 0, hi = items.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tops[mid] + heightOf(mid) <= y) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  function take(i) {
    const isHead = items[i].header != null;
    let node = (isHead ? headPool : rowPool).pop();
    if (!node) {
      if (isHead) {
        node = document.createElement("div");
        node.className = "section-header vlist-header";
      } else {
        node = createRow();
        node.classList.add("vlist-row");
      }
      el.append(node);
    } else node.hidden = false;
    if (isHead) node.textContent = items[i].header;
    else bindRow(node, items[i], i);
    node.style.transition = ""; // B525: a collapse's leftovers
    node.style.opacity = "";
    node.style.transform = `translateY(${tops[i]}px)`;
    return node;
  }

  function release(i, node) {
    node.hidden = true; // stays in the DOM: re-showing is cheaper than re-inserting
    (node.classList.contains("vlist-header") ? headPool : rowPool).push(node);
  }

  // The scrollTop at which the list's top meets the top of the window. The window starts below the scroller's padding
  // (a page's is its nav bar, and the sticky header sits under that), which offsetTop counts in.
  const listTop = () => el.offsetTop - (parseFloat(globalThis.getComputedStyle?.(scroller).paddingTop) || 0);

  function update() {
    frame = 0;
    if (!items.length) {
      for (const [i, n] of live) release(i, n);
      live.clear();
      sticky.hidden = true;
      return;
    }
    // Where the list starts (listTop), cached: reading offsetTop right after moving rows forced a full layout
    // every frame of a fling. Re-read only when sizes change (onResize) or the items do.
    offset ??= listTop();
    const top = scroller.scrollTop - offset;
    viewH ||= scroller.clientHeight;
    const first = indexAt(Math.max(0, top - OVERSCAN));
    const last = indexAt(Math.min(total - 1, top + viewH + OVERSCAN));
    for (const [i, n] of live) if (i < first || i > last) { release(i, n); live.delete(i); }
    for (let i = first; i <= last; i++) if (!live.has(i)) live.set(i, take(i));
    placeSticky(top);
  }

  // The header of the section at the top of the window, pushed up when the next header meets it.
  function placeSticky(top) {
    if (!headers.length || top < 0) { sticky.hidden = true; return; }
    let h = -1;
    let lo = 0, hi = headers.length - 1;
    while (lo <= hi) { // last header at or above top
      const mid = (lo + hi) >> 1;
      if (tops[headers[mid]] <= top) { h = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (h < 0) { sticky.hidden = true; return; }
    sticky.hidden = false;
    const text = items[headers[h]].header;
    if (text !== stickyText) { sticky.textContent = text; stickyText = text; }
    const next = headers[h + 1];
    const push = next === undefined ? 0 : Math.min(0, tops[next] - top - headerHeight);
    const y = push; // CSS sticky keeps it at the top; only the push is ours
    if (y !== stickyY) { sticky.style.transform = `translateY(${y}px)`; stickyY = y; }
  }

  function settle() {
    idleTimer = 0;
    if (!idle) return;
    offset ??= listTop();
    const top = scroller.scrollTop - offset;
    for (const [i, n] of live) {
      if (items[i].header == null && tops[i] + rowHeight > top && tops[i] < top + viewH) idle(n, items[i]);
    }
  }

  // Rows are placed in the scroll event itself, not a frame later: the browser sends one scroll event per frame,
  // and waiting for the next frame left the rows a frame behind, so dragging the scroll bar (thousands of px a
  // move) mostly showed the placeholder rows.
  // B725: idle ran only after scrolling stopped, so icons never loaded mid-scroll. Now a row that is on screen gets its
  // idle call during the scroll too, at most one pass per ~50 ms, once per row/item (settle still covers the rest).
  let lastPass = 0;
  const passed = new WeakMap();
  function scrollPass() {
    offset ??= listTop();
    const top = scroller.scrollTop - offset;
    for (const [i, n] of live) {
      const item = items[i];
      if (item.header != null || passed.get(n) === item) continue;
      if (tops[i] + rowHeight > top && tops[i] < top + viewH) { passed.set(n, item); idle(n, item); }
    }
  }

  function onScroll() {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    update();
    if (idle) {
      const now = Date.now();
      if (now - lastPass >= 50) { lastPass = now; scrollPass(); }
      clearTimeout(idleTimer);
      idleTimer = setTimeout(settle, 120);
    }
  }
  let offset = null; // see update()
  const onResize = () => { viewH = scroller.clientHeight; offset = null; onScroll(); if (held && viewH) keepItems(held); };
  const onUserScroll = () => { scrolledAt = Date.now(); onScroll(); };

  scroller.addEventListener("scroll", onUserScroll, { passive: true });
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(onResize) : null;
  ro?.observe(scroller);
  ro?.observe(el); // the list moved or resized: re-read its offset

  // B525: UITableView's delete in a virtualised list: the row fades out and the rows under it slide up into its place
  // (transform and opacity only), then the item is gone from the list for good (a header left with nothing under it
  // goes too). Nothing is redrawn, so the scroll position stays. -> a promise that resolves when it has ended, or
  // null when the item is not in the list. `busy` holds it while it runs; setItems ends it at once.
  const COLLAPSE_MS = 260;
  let collapsing = null; // { done(), promise }
  function collapseItem(item) {
    if (collapsing) collapsing.finish();
    const i = items.indexOf(item);
    if (i < 0 || items[i].header != null) return null;
    const gone = new Set([i]);
    if (items[i - 1]?.header != null && (i + 1 >= items.length || items[i + 1].header != null)) gone.add(i - 1);
    let promise;
    const state = { finish: null, promise: null };
    promise = new Promise((resolve) => {
      let timer = 0;
      const finish = () => {
        if (state.finish !== finish) return;
        state.finish = null;
        clearTimeout(timer);
        collapsing = null;
        const next = items.filter((_, k) => !gone.has(k));
        for (const [k, n] of live) release(k, n);
        live.clear();
        layout(next);
        offset = null;
        stickyText = null;
        stickyY = null;
        update();
        resolve();
      };
      state.finish = finish;
      timer = setTimeout(finish, COLLAPSE_MS + 40);
    });
    state.promise = promise;
    collapsing = state;
    let shift = 0;
    for (let k = 0; k < items.length; k++) {
      const node = live.get(k);
      if (gone.has(k)) {
        shift += heightOf(k);
        if (node) { node.style.transition = `opacity ${COLLAPSE_MS}ms ease-out`; node.style.opacity = "0"; }
      } else if (node && shift) {
        node.style.transition = `transform ${COLLAPSE_MS}ms ease-out`;
        node.style.transform = `translateY(${tops[k] - shift}px)`;
      }
    }
    return promise;
  }

  // F618: setItems for a list that only lost (or gained) some rows while the user is looking at it (a filter whose
  // answers come in): the first row on screen stays where it is, rows that stay keep their node, and the ones under a
  // row that went slide up into its place (transform only). Held back while the list scrolls (setting scrollTop would
  // stop a fling) or isn't shown.
  let held = null, heldTimer = 0, scrolledAt = 0;
  const keyOf = (it) => (it.header != null ? `#${it.header}` : `${it.id}\n${it.key}`);
  function keepItems(list) {
    clearTimeout(heldTimer);
    held = null;
    if (collapsing) collapsing.finish();
    // F628: the same rows read again can say more about one (a tvOS badge), so only the very same items are left alone
    if (list.length === items.length && list.every((it, i) => it === items[i])) return;
    if (scroller.clientHeight === 0) { held = list; return; } // onResize, once it is shown
    if (Date.now() - scrolledAt < 200) { held = list; heldTimer = setTimeout(() => keepItems(list), 200); return; }
    offset ??= listTop();
    const top = scroller.scrollTop - offset;
    const at = new Map(list.map((it, i) => [keyOf(it), i]));
    const was = new Map(); // key -> { y on screen, node }
    for (const [i, n] of live) {
      if (was.has(keyOf(items[i]))) { release(i, n); live.delete(i); } // two items with one key: a row kept twice would be left on screen for good
      else was.set(keyOf(items[i]), { y: tops[i] - top, node: n, item: items[i] });
    }
    let anchor = null;
    if (top > 0 && items.length) {
      for (let i = indexAt(top); i < items.length && !anchor; i++) {
        if (items[i].header == null && at.has(keyOf(items[i]))) anchor = { key: keyOf(items[i]), y: tops[i] - top };
      }
    }
    for (const [i, n] of live) if (!at.has(keyOf(items[i]))) release(i, n);
    live.clear();
    stickyText = null;
    stickyY = null;
    layout(list);
    for (const [key, old] of was) {
      const i = at.get(key);
      if (i === undefined) continue;
      if (items[i].header == null && items[i] !== old.item) bindRow(old.node, items[i], i);
      old.node.style.transform = `translateY(${tops[i]}px)`;
      live.set(i, old.node);
    }
    if (anchor) {
      const to = offset + tops[at.get(anchor.key)] - anchor.y;
      if (to !== scroller.scrollTop) scroller.scrollTop = to;
    }
    update();
    const now = scroller.scrollTop - offset;
    let shift = 0;
    for (const [i, n] of live) {
      const old = was.get(keyOf(items[i]));
      if (old) shift = Math.max(shift, old.y - (tops[i] - now));
    }
    if (!shift) return;
    for (const [i, n] of live) {
      const old = was.get(keyOf(items[i]));
      const from = old ? old.y + now : tops[i] + shift; // a row new to the window comes up with the rest
      if (from !== tops[i]) {
        n.animate?.([{ transform: `translateY(${from}px)` }, { transform: `translateY(${tops[i]}px)` }], { duration: COLLAPSE_MS, easing: "ease-out" });
      }
    }
  }

  function setItems(list) {
    if (collapsing) collapsing.finish();
    clearTimeout(heldTimer);
    held = null;
    offset = null;
    for (const [i, n] of live) release(i, n);
    live.clear();
    stickyText = null;
    stickyY = null;
    layout(list);
    // Bind on the next frame, once the list is in the document and the scroller has its size.
    if (!frame) frame = requestAnimationFrame(update);
    if (idle) { clearTimeout(idleTimer); idleTimer = setTimeout(settle, 120); }
  }

  // F503: the rows from `first` on, just added by setItems, come in from a row below (transform and opacity only).
  function slideIn(first) {
    requestAnimationFrame(() => { // after setItems' own frame placed them
      for (const [i, n] of live) {
        if (i < first) continue;
        n.animate?.([{ transform: `translateY(${tops[i] + rowHeight}px)`, opacity: 0 }, { transform: `translateY(${tops[i]}px)`, opacity: 1 }],
          { duration: 350, easing: "cubic-bezier(.25,.8,.25,1)" });
      }
    });
  }

  layout(items);
  if (items.length) frame = requestAnimationFrame(update);
  if (idle && items.length) idleTimer = setTimeout(settle, 120);

  return {
    el,
    setItems,
    keepItems,
    collapseItem,
    slideIn,
    get busy() { return collapsing?.promise ?? null; },
    get size() { return items.length; },
    refresh: () => { for (const [i, n] of live) if (items[i].header == null) bindRow(n, items[i], i); },
    // Each header's text and the scrollTop that puts it at the top of the window (the section index jumps there).
    // Measured now and kept, so the rows and the sticky header are placed from the same offset after the jump, also
    // when the jump ends where the list already is and no scroll event comes.
    headerTops: () => {
      const was = offset;
      offset = listTop();
      if (was !== null && was !== offset) update();
      return headers.map((i) => ({ text: items[i].header, top: offset + tops[i] }));
    },
    destroy() {
      scroller.removeEventListener("scroll", onUserScroll);
      clearTimeout(heldTimer);
      held = null;
      ro?.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(idleTimer);
      el.remove(); // B559: a list drawn again next to it must not stack under it
    },
  };
}

// Cydia's name-sorted list: a header before each new first letter. `letter(item)` gives it.
export function withLetterHeaders(rows, letter) {
  const out = [];
  let cur = null;
  for (const r of rows) {
    const l = letter(r);
    if (l !== cur) { out.push({ header: l }); cur = l; }
    out.push(r);
  }
  return out;
}
