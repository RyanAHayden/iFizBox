// B697b: content.js's flow with the browser stubbed, each run in a context of its own (run by ../test_links.py): the Open
// banner is offered on every page of a mapped domain, the automatic open or not, so it is there when Safari comes back
// from the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const here = new URL(".", import.meta.url);
const src = (f) => fs.readFileSync(new URL(f, here), "utf8");
const map = { apps: { "com.google.ios.youtube": { domains: ["www.youtube.com", "m.youtube.com"], schemes: ["youtube"] } } };

// Runs rules.js and content.js on `href`; returns {calls: the banner.run calls, loc}.
async function visit(href, { referrer = "", store = {}, local = {}, loaded = true, hold = {}, nav = {} } = {}) {
  const calls = [];
  const asks = [];
  const assigned = [];
  const delays = [];
  const listeners = [];
  const loc = { href, hostname: new URL(href).hostname, assign: (u) => assigned.push(u) };
  const sandbox = {
    URL,
    setTimeout: (f, d) => { delays.push(d); f(); },
    addEventListener: (t, f) => { if (t === "load") listeners.push(f); },
    location: loc,
    navigation: { addEventListener: (t, f) => { (nav[t] ??= []).push(f); } },
    document: { referrer, readyState: loaded ? "complete" : "loading", addEventListener: (t, f) => { (hold[t] ??= []).push(f); } },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    browser: {
      runtime: { sendMessage: async () => map },
      storage: { local: {
        get: async (k) => (k in local ? { [k]: local[k] } : {}),
        set: async (o) => { Object.assign(local, o); },
      } },
    },
  };
  sandbox.window = sandbox; sandbox.top = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src("rules.js"), sandbox);
  sandbox.ifizboxBanner = { run: (...a) => calls.push(a), ask: (p, answer) => asks.push({ p, answer }) };
  vm.runInContext(src("content.js"), sandbox);
  await new Promise((r) => setTimeout(r, 20));
  return { calls, loc, asks, local, assigned, delays, fireLoad: () => listeners.forEach((f) => f()) };
}

const YT = "com.google.ios.youtube";
const TARGET = "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ";

// B716: no alert of our own and no stored answer: the page loads, then location.assign(target) after a short timeout, so
// Safari asks its own "Open in the app?"
test("mapped page: no ask of our own, opens through location.assign after load and a delay", async () => {
  const r = await visit("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(r.asks.length, 0);
  assert.deepEqual(r.assigned, [TARGET]);
  assert.equal(r.calls.length, 1);
  assert.ok(r.delays.some((d) => d >= 200), "waits a moment after load: " + r.delays);
  assert.equal(Object.keys(r.local).length, 0, "nothing stored");
});

test("not opened before the page has loaded", async () => {
  const r = await visit("https://www.youtube.com/watch?v=dQw4w9WgXcQ", { loaded: false });
  assert.deepEqual(r.assigned, []);
  r.fireLoad();
  assert.deepEqual(r.assigned, [TARGET]);
});

test("a page the open already ran on: the banner, and no second open", async () => {
  const href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const r = await visit(href, { store: { "ifizbox.links.tried": href } });
  assert.equal(r.assigned.length, 0);
  assert.equal(r.calls.length, 1);
});

test("a link within the site: the banner, no open", async () => {
  const href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const r = await visit(href, { referrer: "https://www.youtube.com/" });
  assert.equal(r.assigned.length, 0);
  assert.equal(r.calls.length, 1);
});

test("a page no app claims: left alone (banner.js draws nothing for it)", async () => {
  const href = "https://www.example.org/";
  const r = await visit(href);
  assert.equal(r.loc.href, href);
});

// F604: the app's Open banner switch (banner: false in the map) turns the banner off; the automatic open stays
test("banner off in the map: no banner, the app still opens", async () => {
  const saved = map.banner;
  map.banner = false;
  try {
    const r = await visit("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {});
    assert.equal(r.calls.length, 0);
    assert.deepEqual(r.assigned, [TARGET]);
  } finally { if (saved === undefined) delete map.banner; else map.banner = saved; }
});

// B722: the page's own "Open Instagram" button and top "Open" banner go to the App Store (a re-signed app has no
// universal-link claim): a tap on one of them opens the app's link instead.
const IG = { apps: { "com.burbn.instagram": { domains: ["www.instagram.com"], schemes: ["instagram"] } } };
const REEL = "https://www.instagram.com/reel/DSg3yZ1jE1x/";
function el({ text = "", href = "", tag = "button" } = {}) {
  const e = { tag, textContent: text, getAttribute: (n) => (n === "href" ? href : null), href };
  e.closest = () => e;
  return e;
}
async function tap(target, { href = REEL, referrer = "" } = {}) {
  const hold = {};
  const saved = map.apps;
  map.apps = IG.apps;
  try {
    const r = await visit(href, { referrer, store: { "ifizbox.links.tried": href }, hold });
    const ev = { target, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
    (hold.click ?? []).forEach((f) => f(ev));
    return { ev, assigned: r.assigned };
  } finally { map.apps = saved; }
}
const IGTARGET = "instagram://media?id=" ;

test("page's Open Instagram button: opens the app link, not the page's own", async () => {
  const r = await tap(el({ text: "Open Instagram" }));
  assert.ok(r.ev.defaultPrevented && r.ev.stopped);
  assert.equal(r.assigned.length, 1);
  assert.ok(r.assigned[0].startsWith(IGTARGET), r.assigned[0]);
});

test("page's top Open banner and App Store links: the same", async () => {
  assert.equal((await tap(el({ text: "Open" }))).assigned.length, 1);
  const a = await tap(el({ tag: "a", href: "https://apps.apple.com/app/instagram/id389801252", text: "Get" }));
  assert.equal(a.assigned.length, 1);
});

// B723: Instagram's real reel page (rendered on an iPhone user agent): a role=button div "Open Instagram" and a link
// "Open app" to applink.instagram.com; a link to that host opens the app link whatever its text.
test("Instagram's real markup: Open app link to applink.instagram.com, in any wording", async () => {
  const href = "https://applink.instagram.com/reel/DSg3yZ1jE1x/?ig_mid=X&utm_source=igweb&fall_back_to_web=false";
  assert.equal((await tap(el({ tag: "a", href, text: "Open app" }))).assigned.length, 1);
  assert.equal((await tap(el({ tag: "a", href, text: "Use the app" }))).assigned.length, 1);
  assert.equal((await tap(el({ text: "Open Instagram", tag: "div" }))).assigned.length, 1);
});

// B721, on the 15 Pro: Like and other buttons of the web reel page have a script navigate to applink.instagram.com,
// which redirects to a page (launch_app_store=true) that opens the app and then the App Store.
async function navigateTo(url, { cancelable = true, apps = IG.apps } = {}) {
  const nav = {};
  const saved = map.apps;
  map.apps = apps;
  try {
    const r = await visit(REEL, { store: { "ifizbox.links.tried": REEL }, nav });
    const ev = { cancelable, destination: { url }, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    (nav.navigate ?? []).forEach((f) => f(ev));
    return { ev, assigned: r.assigned };
  } finally { map.apps = saved; }
}
const IGLINKS = { "com.burbn.instagram": { domains: ["www.instagram.com", "applink.instagram.com"], schemes: ["instagram"] } };

test("the page's script going to applink or the App Store page: stopped, the app link opens", async () => {
  for (const url of [
    "https://applink.instagram.com/reel/DSg3yZ1jE1x/?utm_source=igweb&fall_back_to_web=false",
    "https://www.instagram.com/reel/DSg3yZ1jE1x/?utm_source=igweb&launch_app_store=true",
  ]) {
    const r = await navigateTo(url, { apps: IGLINKS });
    assert.ok(r.ev.defaultPrevented, url);
    assert.equal(r.assigned.length, 1, url);
    assert.ok(r.assigned[0].startsWith(IGTARGET), r.assigned[0]);
  }
});

test("other navigations, and ones for no installed app, are left alone", async () => {
  for (const [url, opts] of [
    ["https://www.instagram.com/reel/DSg3yZ1jE1x/?l=1", { apps: IGLINKS }],
    ["instagram://media?id=1", { apps: IGLINKS }],
    ["https://applink.instagram.com/reel/DSg3yZ1jE1x/", { apps: {} }],
    ["https://applink.instagram.com/reel/DSg3yZ1jE1x/", { apps: IGLINKS, cancelable: false }],
  ]) {
    const r = await navigateTo(url, opts);
    assert.equal(r.ev.defaultPrevented, false, url);
    assert.equal(r.assigned.length, 0, url);
  }
});

test("other taps are left alone", async () => {
  const r = await tap(el({ text: "Log in" }));
  assert.equal(r.ev.defaultPrevented, false);
  assert.equal(r.assigned.length, 0);
});
