// Concept: the iOS 5 era's status bar (ios5.css #sb5), drawn by the app in the strip above the nav bar while the
// shell hides iOS's own (a build would set prefersStatusBarHidden in the iOS 5 era). Glyphs redrawn as SVG from the
// Teehan+Lax iOS 5 kit ("top bar (application)": blue bars and Wi-Fi #1dadfb to #0775f1, battery frame #565656, its
// charge #85e149 / #278507). What a real app can show: the time, the battery level and charging (UIDevice), Wi-Fi or
// not (NWPathMonitor). Signal strength and the carrier name are no longer given to apps: the bars are full and the
// carrier is the app's name. The battery follows device.battery (F564); with no bridge it stays a fixed 100 % charging.

import { NAME } from "../brand.js";
import { nativeBridge } from "../native.js";

// one gradient per glyph: a url(#id) shared with a hidden glyph (the bars, beside an island) paints nothing
const blue = (id) => `<linearGradient id="${id}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#0775f1"/><stop offset="1" stop-color="#1dadfb"/></linearGradient>`;
const BARS = `<svg class="sb5-bars" width="19" height="11" viewBox="0 0 19 11"><defs>${blue("sb5b")}</defs>${
  [[0, 7], [4, 5.5], [8, 4], [12, 2], [16, 0]].map(([x, y]) => `<rect x="${x}" y="${y}" width="3" height="${11 - y}" rx=".5" fill="url(#sb5b)" stroke="#094fc3" stroke-width=".5"/>`).join("")}</svg>`;
const WIFI = `<svg class="sb5-wifi" width="17" height="12" viewBox="0 0 17 12"><defs>${blue("sb5w")}</defs>
  <path fill="url(#sb5w)" d="M8.5 0C5.2 0 2.2 1.3 0 3.4l1.5 1.6C3.3 3.3 5.8 2.2 8.5 2.2s5.2 1.1 7 2.8L17 3.4C14.8 1.3 11.8 0 8.5 0z
    M8.5 4.3c-2.1 0-4 .8-5.4 2.2l1.5 1.6c1-1 2.4-1.6 3.9-1.6s2.9.6 3.9 1.6l1.5-1.6c-1.4-1.4-3.3-2.2-5.4-2.2z
    M8.5 8.5c-1 0-1.8.4-2.4 1L8.5 12l2.4-2.5c-.6-.6-1.4-1-2.4-1z"/></svg>`;
const BATTERY = `<svg class="sb5-batt" width="25" height="11" viewBox="0 0 25 11">
  <defs><linearGradient id="sb5g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#44a447"/><stop offset=".2" stop-color="#278507"/>
    <stop offset=".62" stop-color="#85e149"/><stop offset=".81" stop-color="#bdf785"/><stop offset="1" stop-color="#51bb1d"/></linearGradient></defs>
  <rect x=".5" y=".5" width="21" height="10" rx="1.2" fill="none" stroke="#565656"/>
  <rect x="22" y="3.5" width="2" height="4" rx=".6" fill="#565656"/>
  <rect class="sb5-fill" x="2" y="2" width="18" height="7" fill="url(#sb5g)"/>
  <path class="sb5-plug" fill="#000" d="M4 5h4.5L10 3h4v1h2v1h-2v2h2v1h-2v1h-4L8.5 7H4z"/></svg>`; // the plug: cord from the left, two prongs right (iPhone 4)

// F564: the battery glyph from UIDevice's level (0...1, or -1 unknown) and state (unknown|unplugged|charging|full).
// The fill is the kit's art scaled to the level (18 wide at 100 %); the plug shows only while charging or full.
export function batteryLook(level, state) {
  const known = typeof level === "number" && level >= 0 && level <= 1;
  const pct = known ? Math.round(level * 100) : 100;
  const width = known ? (pct > 0 ? Math.max(1, Math.round(18 * level * 10) / 10) : 0) : 18;
  return { text: `${pct}%`, width, plug: state === "charging" || state === "full" || !known };
}

function showBattery(bar, level, state) {
  const look = batteryLook(level, state);
  bar.querySelector(".sb5-pct").textContent = look.text;
  bar.querySelector(".sb5-fill").setAttribute("width", String(look.width));
  bar.querySelector(".sb5-plug").style.display = look.plug ? "" : "none";
}

const two = (n) => String(n).padStart(2, "0");
const clock = (d) => `${d.getHours() % 12 || 12}:${two(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;

// B619: iOS's own bar is hidden, and UIKit sends no status bar tap then: a tap on this bar scrolls the page to the top.
export function barTap(bar, onTap) {
  if (typeof onTap === "function") bar.addEventListener("click", () => onTap());
}

export function mountStatusBar5(doc = document, onTap) {
  if (doc.getElementById("sb5")) return;
  const bar = doc.createElement("div");
  bar.id = "sb5";
  bar.setAttribute("aria-hidden", "true");
  bar.innerHTML = `<span class="sb5-side">${BARS}<span class="sb5-carrier">${NAME}</span>${WIFI}</span>
    <span class="sb5-time"></span><span class="sb5-side"><span class="sb5-pct">100%</span>${BATTERY}</span>`;
  doc.body.append(bar);
  barTap(bar, onTap);
  // F564: the shell pushes the level on start (the reply) and on every change (ifizboxBattery); no bridge: 100 % charging
  globalThis.ifizboxBattery = (level, state) => showBattery(bar, level, state);
  try {
    nativeBridge()?.call?.("device.battery", {})?.then((r) => r && showBattery(bar, r.level, r.state), () => {});
  } catch { /* keep the fixed look */ }
  const time = bar.querySelector(".sb5-time");
  // a notch or an island: the strip is taller than iOS 5's 20 pt, and its middle is taken
  const layout = () => bar.classList.toggle("sb5-ears", bar.getBoundingClientRect().height > 30);
  const tick = () => { time.textContent = clock(new Date()); layout(); };
  tick();
  setInterval(tick, 10000);
  addEventListener("resize", layout);
}
