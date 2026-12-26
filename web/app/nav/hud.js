// The "Reloading Data" HUD: a dark rounded box with a 12-spoke spinner and a bold label, over a clear scrim that
// eats taps until it goes. showHUD() returns hide(), and hide.done(label) ends it on a checkmark. Fades and spins by
// opacity/transform only. Its look (box, label, spinner and checkmark art) is all in ios6.css's HUD look-only stretch.

// B732: one box on screen at a time. The newest HUD shows; older ones still running wait out of sight and come back
// when it goes, and one still fading out is taken off at once (so a job's next step reads as the label changing).
const running = []; // scrims not yet hidden, oldest first
const fading = new Set();
// Those still on the page: one something else removed is forgotten.
const onPage = () => {
  for (let i = running.length - 1; i >= 0; i--) if (!running[i].isConnected) running.splice(i, 1);
  return running;
};

export function showHUD(text = "Reloading Data") {
  const scrim = document.createElement("div");
  scrim.className = "hud-scrim";
  scrim.innerHTML = '<div class="hud" role="status" aria-live="polite">' +
    '<span class="hud-spinner" aria-hidden="true"></span>' + // F166: UIKit's WhiteLarge spinner (ios6.css --spinner-large)
    '<span class="hud-label"></span></div>';
  scrim.querySelector(".hud-label").textContent = text;
  const under = onPage().at(-1);
  const replaces = Boolean(under) || [...fading].some((s) => s.isConnected);
  for (const s of fading) s.remove();
  fading.clear();
  if (under) under.style.display = "none";
  running.push(scrim);
  document.body.append(scrim);
  if (!replaces) scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: "ease-out" });
  let hidden = false;
  const hide = function hide() {
    if (hidden) return;
    hidden = true;
    const list = onPage(), i = list.indexOf(scrim);
    const top = i >= 0 && i === list.length - 1;
    if (i >= 0) list.splice(i, 1);
    if (list.length) { // another is running: go without a fade, and show the newest of the rest
      scrim.remove();
      if (top) list.at(-1).style.display = "";
      return;
    }
    fading.add(scrim);
    const gone = () => { fading.delete(scrim); scrim.remove(); };
    const a = scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: "ease-in", fill: "forwards" });
    a.finished.then(gone, gone);
  };
  // hide.done("Done"): the spinner becomes a white circled checkmark with the label, held a moment, then the HUD
  // fades, so the end of a long job is plain to see.
  hide.done = (label = "Done", hold = 1100) => {
    if (hidden) return;
    // The checkmark's art is ios6.css's --hud-check, so a style can swap it.
    scrim.querySelector(".hud-spinner").outerHTML = '<span class="hud-check" aria-hidden="true"></span>';
    scrim.querySelector(".hud-label").textContent = label;
    scrim.querySelector(".hud-check").animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: 0.7 }, { transform: "none" }],
      { duration: 260, easing: "ease-out" });
    setTimeout(hide, hold);
  };
  return hide;
}

// A HUD whose label changes as a job goes on: { set(text), hide, done(label) } (hide and done as showHUD's).
export function liveHUD(text) {
  const hide = showHUD(text);
  const label = typeof document === "undefined" ? null : [...document.querySelectorAll(".hud-label")].at(-1);
  return { set: (t) => { if (label) label.textContent = t; }, hide, done: (t) => hide.done(t) };
}
