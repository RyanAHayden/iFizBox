// F665a: Add to App's page: its rows as Installed's, the search, User | Recent, App Store copies and apps the tweak
// doesn't name under their own headers, what a tap and leaving the page answer, and the page reached from addToApp.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openAddToApp, addToAppList, noAppText } from "./addtoapp.js";
import { pageKind, nav, render } from "./installed.js";
import { parse, format, mountLink } from "../router.js";
import { pageShown } from "../nav/pagestate.js";
import { fakeDocument, fakePage, tick, withDocument } from "../fakes.test-helper.js";
import { HOW_TO_GET_ONE } from "../core/tweaks.js";

const day = (d) => Date.UTC(2026, 0, d, 12);
const app = (bundleId, name, o = {}) => ({ bundleId, name, from: "My IPAs", ...o });
const DATA = {
  name: "Fixture", works: "Zed",
  made: [app("com.z", "Zed", { version: "2.0", date: day(1), sourceName: "Repo One" }), app("com.a", "Alpha", { version: "1.5", date: day(3) })],
  locked: [app("com.l", "Locked App", { version: "9" })],
  not: [app("com.n", "Nope", { from: "Signed" })],
};

const doc = Object.assign(fakeDocument(), { head: { append() {} } });
const withDoc = (f) => withDocument(f, doc);

// The router's part: go() pushes on the route showing (mountLink), back() returns to it; each change is a hashchange.
function fakeWin(from = "#/sources/k/package%3Ax") {
  const heard = new Set();
  const stack = [from];
  const win = {
    location: { hash: from },
    addEventListener: (_, f) => heard.add(f), removeEventListener: (_, f) => heard.delete(f),
    show(hash) { win.location.hash = hash; for (const f of [...heard]) f(); },
  };
  const go = (to) => { const at = parse(win.location.hash); stack.push(format(mountLink(at, to) ?? to)); win.show(stack.at(-1)); };
  const back = () => { stack.pop(); win.show(stack.at(-1)); };
  return { win, go, back, heard };
}

// The page opened and drawn: { body, done (the promise), rows(), headers(), route, back, win }.
function open(data = DATA, opts = {}) {
  const w = fakeWin();
  const alerts = [];
  const done = openAddToApp(data, { win: w.win, go: w.go, back: w.back, icons: async () => new Map(), alert: async (o) => { alerts.push(o); return 0; }, ...opts });
  const route = { tab: "installed", path: [parse(w.win.location.hash).path.at(-1)] };
  const body = fakePage();
  body.className = "page-body plain";
  const info = nav(route);
  render(body, route, {});
  const text = (sel) => body.querySelectorAll(sel).map((n) => n.textContent);
  return { ...w, done, route, body, info, alerts, names: () => text(".cell-label"), headers: () => text(".section-header"),
    row: (name) => body.querySelectorAll(".cell").find((li) => li.querySelector(".cell-label").textContent === name) };
}

test("the route is a page of Installed's, pushed over the tweak's page on whatever tab shows it", () => withDoc(() => {
  const p = open();
  assert.match(p.win.location.hash, /^#\/sources\/k\/package%3Ax\/~installed\/addtoapp%3A\d+$/);
  assert.equal(pageKind(p.route), "addtoapp");
  assert.equal(p.info.title, "Add to App");
  assert.deepEqual(p.info.titleView.querySelectorAll(".scope-segment").map((b) => b.textContent), ["User", "Recent"]);
  assert.ok(p.body.querySelector(".installed-search"), "a search bar pinned over the list");
  assert.ok(p.body.querySelector(".search-results"));
}));

test("rows: icon, name, version and where it came from; the fitting apps under letters, then locked, then not targeted", () => withDoc(() => {
  const p = open();
  assert.deepEqual(p.names(), ["Alpha", "Zed", "Locked App", "Nope"]);
  assert.deepEqual(p.headers(), ["A", "Z", "Can't Take Tweaks", "Not Targeted"]);
  const zed = p.row("Zed");
  assert.equal(zed.querySelector(".cell-icon").textContent, "Z");
  assert.equal(zed.querySelector(".cell-detail").textContent, "2.0");
  assert.match(zed.querySelector(".cell-subtitle").textContent, /^Repo One · .*2026/);
  assert.equal(p.row("Nope").querySelector(".cell-subtitle").textContent, "Signed");
}));

// F665b1: on the phone the icon images drew at their own size (1024px) over the page: nothing sized them.
test("F665b1: every group's list is one tweaks.css sizes the icon images in", () => withDoc(() => {
  const p = open();
  for (const name of ["Alpha", "Locked App", "Nope"]) assert.ok(p.row(name).parentNode.classList.contains("addtoapp-apps"), name);
  const css = readFileSync(new URL("../tweaks.css", import.meta.url), "utf8");
  assert.match(css, /\.addtoapp-apps \.cell-icon img:not\(\.app-corner-badge\) \{[^}]*width: 100%; height: 100%/);
}));

test("App Store copies are greyed, can't be tapped, and How to Get One says how; the rest can't be tapped either", () => withDoc(async () => {
  const p = open();
  const locked = p.row("Locked App");
  assert.ok(locked.classList.contains("tw-locked"));
  assert.equal(locked.querySelector(".cell-detail").textContent, "App Store copy");
  assert.equal(locked.querySelector("button"), null);
  assert.ok(p.row("Nope").classList.contains("tw-locked"));
  assert.equal(p.row("Nope").querySelector("button"), null);
  await p.body.querySelector(".link-button").click();
  assert.equal(p.alerts[0].title, HOW_TO_GET_ONE);
}));

test("search narrows every group, and says when nothing matches", () => withDoc(async () => {
  const p = open();
  const input = p.body.querySelector("input");
  input.value = "locked";
  await input.fire("input");
  assert.deepEqual(p.names(), ["Locked App"]);
  assert.deepEqual(p.headers(), ["Can't Take Tweaks"]);
  input.value = "qqq";
  await input.fire("input");
  assert.deepEqual(p.names(), []);
  assert.match(p.body.querySelector(".search-results").textContent, /No matches\./);
}));

test("Recent: the fitting apps newest first under their days, the choice kept over a redraw", () => withDoc(async () => {
  const p = open();
  await p.info.titleView.querySelectorAll(".scope-segment")[1].click();
  assert.deepEqual(p.names(), ["Alpha", "Zed", "Locked App", "Nope"]);
  assert.equal(p.headers().length, 4);
  assert.match(p.headers()[0], /2026/);
  const list = addToAppList(DATA, { mode: "recent", locale: "en-US" });
  assert.deepEqual(list.made.map((s) => s.header), ["January 3, 2026", "January 1, 2026"]);
  assert.equal(nav(p.route).titleView.querySelector(".selected").textContent, "Recent");
}));

test("a tap goes back to the tweak and answers with that app", () => withDoc(async () => {
  const p = open();
  await p.row("Zed").querySelector("button").click();
  assert.equal(await p.done, DATA.made[0]);
  assert.equal(p.win.location.hash, "#/sources/k/package%3Ax");
  assert.equal(p.heard.size, 0);
}));

test("Back answers null; another tab shown meanwhile leaves the page waiting", () => withDoc(async () => {
  const p = open();
  const on = p.win.location.hash;
  let answered;
  p.done.then((v) => { answered = v; });
  p.win.show("#/changes");
  await tick();
  assert.equal(answered, undefined);
  p.win.show(on);
  p.back();
  assert.equal(await p.done, null);
}));

test("after a tab switch, a tap still answers: that Back replaces the entry and fires no hashchange", () => withDoc(async () => {
  const w = fakeWin();
  const from = w.win.location.hash;
  // app.js goBack on a page no longer "pushed": router.replace, then the page below is shown again
  const back = () => { w.win.location.hash = from; pageShown({ tab: "sources", path: [] }, null); };
  const done = openAddToApp(DATA, { win: w.win, go: w.go, back, icons: async () => new Map() });
  const on = w.win.location.hash;
  pageShown({ tab: "sources", path: [] }, null); // the page itself shown: still waiting
  w.win.show("#/changes");
  w.win.show(on);
  const body = fakePage();
  render(body, { tab: "installed", path: [parse(on).path.at(-1)] }, {});
  await body.querySelectorAll(".cell").find((li) => li.textContent.includes("Zed")).querySelector("button").click();
  assert.equal(await done, DATA.made[0]);
  assert.equal(w.heard.size, 0);
}));

test("with no fitting app the page still opens and says so, the others under Not Targeted", () => withDoc(() => {
  const p = open({ name: "Fixture", works: "Zed", made: [], locked: [], not: DATA.not });
  assert.ok(p.body.textContent.includes(noAppText("Fixture", "Zed")));
  assert.deepEqual(p.names(), ["Nope"]);
  const none = open({ name: "Fixture", works: null, made: [], locked: [], not: [] });
  assert.ok(none.body.textContent.includes("Fixture works in apps you don't have."));
}));

test("after a reload there is nothing to list: the page says to open the tweak again", () => withDoc(() => {
  const body = fakePage();
  render(body, { tab: "installed", path: ["addtoapp:999"] }, {});
  assert.match(body.textContent, /Open the tweak again/);
}));
