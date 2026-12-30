// Find Sources (screens/findsources.js): the page over core/directory.js (made-up sources), its search, its whole
// lists, ADD's Unknown Source question, the rows Search takes from it, and no import loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeDocument, fakePage, memStorage, fakeIndexedDB, tick } from "../fakes.test-helper.js";

const app = (n, b, t) => ({ n, b, d: `${n} does things`, i: "", t });
const LIST = [
  { url: "https://alpha.test/apps.json", name: "Alpha Apps", icon: "", first: "2026-01-02", upd: "2026-03-01", stars: 1200, count: 2,
    apps: [app("Paint Box", "test.paint", "2026-03-01"), app("Note Pad", "test.note", "2026-02-01")] },
  { url: "https://beta.test/repo.json", name: "Beta Shelf", icon: "", first: "2026-02-02", upd: "2026-02-10", stars: 5, count: 1,
    apps: [app("Paint Pro", "test.paintpro", "2026-02-10")] },
];
const asked = []; // every URL fetched
let online = false;

globalThis.localStorage = memStorage({ "ifizbox.device": "none" });
globalThis.document = fakeDocument();
globalThis.location ??= { hash: "" };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.indexedDB = fakeIndexedDB();
const posted = []; // [url, body] of every POST
let reply = [200, {}]; // what the server answers a POST with
globalThis.fetch = async (url, init) => {
  asked.push(String(url));
  if (online && init?.method === "POST") {
    posted.push([String(url), JSON.parse(init.body)]);
    return { ok: reply[0] === 200, status: reply[0], json: async () => reply[1] };
  }
  if (!online || !String(url).endsWith("/api/directory.json")) throw new Error("offline");
  return { ok: true, json: async () => LIST };
};
delete globalThis.ifizboxNative;

const more = await import("./moresources.js");
const finder = await import("./findsources.js");

const ctx = () => ({ go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {} });
const texts = (el, sel) => el.querySelectorAll(sel).map((n) => n.textContent);
const route = (...path) => ({ tab: "sources", path: ["more", ...path] });
async function draw(r) {
  const body = fakePage(), c = ctx();
  const bar = more.nav(r, c);
  await more.render(body, r, c);
  for (let i = 0; i < 10; i++) await tick();
  return { body, bar };
}

test("offline: a note says the list couldn't be loaded, and it is asked again next time", async () => {
  const { body } = await draw(route());
  assert.match(body.textContent, /Couldn't load the list of sources/);
  online = true;
  const again = await draw(route());
  assert.match(again.body.textContent, /Alpha Apps/);
});

test("the page: New first, each source with ADD and its facts, the credit under them; no source URL is read", async () => {
  const { body, bar } = await draw(route());
  assert.equal(bar.title, "Find Sources");
  assert.equal(bar.right.label, "Submit");
  assert.deepEqual(texts(body, ".cell-label"), ["Beta Shelf", "Alpha Apps"]);
  assert.deepEqual(texts(body, ".section-header"), ["New"]);
  assert.deepEqual(texts(body, ".find-add"), ["ADD", "ADD"]);
  assert.match(texts(body, ".dir-line")[0], /1 app · found /);
  assert.match(body.textContent, /Found on GitHub, on iOS-Hub and by users\./);
  assert.ok(!asked.some((u) => u.includes("alpha.test") || u.includes("beta.test")), asked.join(", "));
});

test("a search finds sources by name and apps in them, in two sections", async () => {
  const { body } = await draw(route("find", "paint"));
  assert.deepEqual(texts(body, ".section-header"), ["Apps"]);
  assert.deepEqual(texts(body, ".cell-label"), ["Paint Box", "Paint Pro"]);
  const named = await draw(route("find", "beta"));
  assert.deepEqual(texts(named.body, ".section-header"), ["Sources"]);
  assert.deepEqual(texts(named.body, ".cell-label"), ["Beta Shelf"]);
  const none = await draw(route("find", "zzz"));
  assert.match(none.body.textContent, /No sources or apps found\./);
});

test("the whole lists: popular sources, and recently updated apps", async () => {
  const s = await draw(route("all", "sources", "popular"));
  assert.equal(s.bar.title, "Popular Sources");
  assert.deepEqual(texts(s.body, ".cell-label"), ["Alpha Apps", "Beta Shelf"]);
  const a = await draw({ tab: "sources", path: ["more", "all", "apps", "updated"] });
  assert.equal(a.bar.title, "Recently Updated Apps");
  assert.deepEqual(texts(a.body, ".cell-label"), ["Paint Box", "Paint Pro", "Note Pad"]);
});

test("ADD asks the Unknown Source question first", async () => {
  const { body } = await draw(route());
  body.querySelectorAll(".find-add")[0].click();
  for (let i = 0; i < 20; i++) await tick();
  assert.match(document.body.textContent, /Unknown Source/);
});

test("Search's rows: apps of sources not added, filtered and placed by how well the name matches", async () => {
  const rows = await finder.forSearch("paint");
  assert.deepEqual(rows.map((r) => r.name), ["Paint Box", "Paint Pro"]);
  assert.ok(finder.passes(rows[0], {}) && !finder.passes(rows[0], { mine: true }) && !finder.passes(rows[0], { price: "paid" }));
  const own = [{ id: "test.paint", name: "Paint Box" }, { id: "x", name: "My Paint" }];
  assert.deepEqual(finder.merge(own, rows, "paint").map((r) => r.name), ["Paint Box", "Paint Pro", "My Paint"]);
});

// The alerts shown while `act` runs, answered in turn: [button, typed text].
async function alerts(act, ...answers) {
  const seen = [];
  const run = act();
  for (let i = 0; i < 60; i++) {
    await tick();
    const box = document.body.querySelectorAll(".alert").at(-1);
    if (!box || box.dataset.answered) continue;
    box.dataset.answered = "1";
    seen.push(box.textContent);
    const [button = "OK", typed] = answers.shift() ?? [];
    if (typed !== undefined) box.querySelector("input").value = typed;
    box.querySelectorAll("button").find((b) => b.textContent === button).click();
  }
  await run;
  return seen;
}
const submitted = (url, answer) => { if (answer) reply = answer; return alerts(() => finder.submit(ctx()), ["Submit", url]); };

test("Submit sends the link to the server; a held one isn't called listed", async () => {
  document.body.replaceChildren();
  const [asks, said] = await submitted("made.test/apps.json", [200, { status: "held", name: "Made Up", count: 1 }]);
  assert.match(asks, /Submit a Source.*Everyone can find it once the link is checked\./);
  assert.deepEqual(posted.at(-1), ["/api/directory/submit", { url: "https://made.test/apps.json" }]);
  assert.match(said, /Source Submitted.*Made Up has 1 app\. If it passes the check, it'll be under New, marked Unknown/);
});

test("Submit: already listed and piracy links aren't sent; the server's refusals are shown", async () => {
  document.body.replaceChildren();
  const before = posted.length;
  assert.match((await submitted("https://ALPHA.test/apps.json/"))[1], /Already Listed.*Alpha Apps is in Find Sources\./);
  const { PIRACY_HOSTS } = await import("../core/piracy-list.js");
  assert.match((await submitted(`https://${PIRACY_HOSTS[0]}/apps.json`))[1], /Can't Be Listed.*known piracy source/);
  assert.equal(posted.length, before);
  assert.match((await submitted("http://10.0.0.1.test/a", [400, { code: "refused", error: "Use a public http or https link." }]))[1], /Can't Be Listed.*public/);
  assert.match((await submitted("made.test/a", [429, { code: "rate_limited", error: "Too many links from here. Try again later." }]))[1], /Couldn't Submit.*Too many/);
  assert.match((await submitted("made.test/a", [200, { status: "waiting", name: "Made Up" }]))[1], /Already Submitted.*Made Up is waiting/);
  assert.match((await submitted("made.test/a", [502, null]))[1], /Couldn't Submit.*Check the connection/);
});

test("Report This Source sends the reason; Cancel sends nothing", async () => {
  document.body.replaceChildren();
  const { reportSource } = await import("./manage.js");
  const row = { label: "Alpha Apps", rec: { url: LIST[0].url } }, before = posted.length;
  reply = [200, { ok: true }];
  await alerts(() => reportSource(row), ["Cancel"]);
  assert.equal(posted.length, before);
  const [asks, said] = await alerts(() => reportSource(row), ["Doesn't Work"]);
  assert.match(asks, /What's wrong with Alpha Apps\?/);
  assert.deepEqual(posted.at(-1), ["/api/directory/report", { url: LIST[0].url, reason: "broken" }]);
  assert.match(said, /Source Reported.*If enough people report it, it gets a warning\./);
});

// The slide watcher (nav/slide.js) over fake elements: a copy of a box that went, fading out, is a
// [data-slide-ghost] appended to the root. Installs the watcher for the rest of this file.
test("the switch, a filter and a search change the list at once: no fading copy of the old one", async () => {
  const { installSlides } = await import("../nav/slide.js");
  const make = document.createElement;
  // What the watcher asks of an element, which the fake DOM doesn't have.
  const measurable = (n) => Object.assign(n, {
    offsetTop: 0, offsetLeft: 0, offsetWidth: 320, offsetHeight: 10, clientHeight: 600, ownerDocument: document,
    getAnimations: () => [], getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 320, height: 10 }),
    matches: (sel) => sel.split(",").some((s) => s.trim().startsWith(".") && n.classList.contains(s.trim().slice(1))),
    cloneNode: () => measurable(make("div")),
  });
  document.createElement = (t) => measurable(make(t));
  let mutated;
  Object.assign(globalThis, {
    Element: class { animate() {} },
    MutationObserver: class { constructor(f) { mutated = f; } observe() {} },
    getComputedStyle: () => ({ display: "block", position: "static", transform: "none" }),
    addEventListener: () => {}, removeEventListener: () => {}, // the Filter panel's route watch
  });
  localStorage.setItem("ifizbox.device", "iphoneos-arm64"); // a jailbroken device: Apps | Tweaks shows
  try {
    assert.equal(installSlides(), true);
    const body = measurable(fakePage());
    body.className = "page-body";
    await more.render(body, route(), ctx());
    const box = body.querySelector(".find-more");
    const settle = async (ms = 0) => { await new Promise((r) => setTimeout(r, ms)); for (let i = 0; i < 20; i++) await tick(); };
    // The watcher's look at the page after a change, as the browser's MutationObserver would give it one.
    const look = () => mutated([{ type: "childList", target: box, addedNodes: [], removedNodes: [{ nodeType: 1, hasAttribute: () => false }] }]);
    const ghosts = (n = body) => n.children.reduce((sum, c) => sum + (c.hasAttribute("data-slide-ghost") ? 1 : ghosts(c)), 0);
    const button = (label) => body.querySelectorAll("button").find((b) => b.textContent === label);
    const changes = async (what, act, ms) => {
      look();
      act();
      await settle(ms);
      look();
      assert.equal(ghosts(), 0, what);
    };
    await settle();
    await changes("Tweaks", () => button("Tweaks").click());
    await changes("Apps", () => button("Apps").click());
    const input = body.querySelector("input");
    await changes("a search", () => { input.value = "beta"; input.fire("input"); }, 400);
    assert.deepEqual(texts(box, ".cell-label"), ["Beta Shelf"]);
    await changes("the search cleared", () => { input.value = ""; input.fire("input"); }, 400);
    await changes("a filter", () => {
      button("Filter").click();
      settle().then(() => document.body.querySelectorAll("button").find((b) => b.textContent.includes("Known Safe")).click());
    }, 50);
    assert.match(box.textContent, /No sources match your filters\./);
  } finally {
    document.createElement = make;
    localStorage.setItem("ifizbox.device", "none");
    for (const k of ["Element", "MutationObserver", "getComputedStyle", "addEventListener", "removeEventListener"]) delete globalThis[k];
  }
});

test("no import loop:nothing this page imports leads back to it or to moresources.js; manage.js leads to neither", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const statics = (file) => [...readFileSync(file, "utf8").matchAll(/(?:^import\s*|^(?:import|export|\})[^;"'()]*?\bfrom\s*)["'](\.[^"']+\.js)["']/gm)]
    .map((m) => resolve(dirname(file), m[1]));
  const reaches = (from) => {
    const seen = new Set(), todo = statics(resolve(here, from));
    while (todo.length) {
      const f = todo.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      todo.push(...statics(f));
    }
    return seen;
  };
  const page = resolve(here, "findsources.js"), moreSources = resolve(here, "moresources.js");
  const got = reaches("findsources.js");
  assert.ok(got.has(resolve(here, "manage.js")) && got.has(resolve(here, "browse.js")), "the walk follows imports");
  assert.ok(!got.has(page) && !got.has(moreSources));
  for (const f of ["manage.js", "browse.js"]) assert.ok(!reaches(f).has(page) && !reaches(f).has(moreSources), f);
});
