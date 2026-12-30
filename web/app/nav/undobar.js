// F193: the bar that says what a swipe just queued, with Undo. iOS 6 had no toast, so it is the kit's
// "Semi-transparent black bar" (the keyboard toolbar, 44pt) docked above the tab bar, the message on the left and the
// blue bar button on the right. It slides up, hides after `duration` ms, and a new one replaces the old. Styles:
// ios6.css (.undo-bar); iOS 7 a flat toolbar, iOS 13 a rounded card and iOS 26 a glass capsule floating over the
// tab bar (B333: style.css's --undo-* hooks place it, each era's sheet paints it). Transform and opacity only.
//
//   showUndoBar({ message, onUndo, duration = 4000 }) -> close()
//   showNoticeBar({ message, duration }) -> close()   the same bar as a passing notice: no button, takes no touch,
//       over sheets, and above the status and bar of a run's progress page (nav/progress.js) while that is up.

let open = null; // { el, close }

export function showNoticeBar({ message, duration = 4000 }) {
  if (!globalThis.document?.body) return () => {};
  return showUndoBar({ message, duration, notice: true });
}

// Keeps `bar` clear of the progress page's foot, which grows when the run's buttons appear. -> stop()
function aboveFoot(bar) {
  const foot = [...document.querySelectorAll(".progress-page .progress-foot")].at(-1);
  if (!foot) return () => {};
  const place = () => {
    const r = foot.getBoundingClientRect();
    bar.style.bottom = r.height && r.top < innerHeight ? `${innerHeight - r.top + 8}px` : ""; // "": the page is away
  };
  place();
  const watch = globalThis.ResizeObserver ? new ResizeObserver(place) : null;
  watch?.observe(foot);
  return () => watch?.disconnect();
}

export function showUndoBar({ message, onUndo, duration = 4000, notice = false }) {
  if (open) open.close(true);
  const bar = document.createElement("div");
  bar.className = "undo-bar";
  bar.setAttribute("role", "status");
  const text = document.createElement("span");
  text.className = "undo-bar-text";
  text.textContent = message;
  const undo = document.createElement("button");
  undo.type = "button";
  undo.className = "bar-button done undo-bar-button"; // the kit's blue bar button (sources.css .bar-button.done)
  undo.textContent = "Undo";
  undo.addEventListener("click", () => { close(); onUndo?.(); });
  bar.append(text);
  if (notice) bar.classList.add("notice-bar");
  else bar.append(undo);
  document.body.append(bar);
  const stopPlacing = notice ? aboveFoot(bar) : () => {};
  // Next frame: from below its own height, so the transition plays.
  requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add("shown")));
  const timer = setTimeout(() => close(), duration);

  function close(instant = false) {
    if (open !== ctl) return;
    open = null;
    clearTimeout(timer);
    stopPlacing();
    if (instant) { bar.remove(); return; }
    bar.classList.remove("shown");
    const gone = () => bar.remove();
    bar.addEventListener("transitionend", gone, { once: true });
    setTimeout(gone, 400);
  }
  const ctl = { el: bar, close };
  open = ctl;
  return () => close();
}
