// The ADD / ADDED button of a source not added yet (More Sources, Find More, Find Sources).
// SPDX-License-Identifier: GPL-3.0-or-later
import { el } from "../nav/ui.js";
import { addRecommended } from "./manage.js";

export function addButton(r, ctx, redraw = () => {}, { add = addRecommended } = {}) {
  const b = el("button", "price-btn rec-add" + (r.added ? " added" : ""), r.added ? "ADDED" : "ADD");
  b.type = "button";
  b.disabled = Boolean(r.added);
  b.setAttribute("aria-label", (r.added ? "Added: " : "Add ") + r.label);
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    if (await add(r, ctx)) {
      b.classList.add("added");
      b.textContent = "ADDED";
      redraw();
    } else b.disabled = false;
  });
  return b;
}
