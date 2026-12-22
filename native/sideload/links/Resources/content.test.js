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
async function visit(href, { referrer = "", store = {} } = {}) {
  const calls = [];
  const loc = { href, hostname: new URL(href).hostname };
  const sandbox = {
    URL, setTimeout,
    location: loc,
    document: { referrer },
    sessionStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    browser: { runtime: { sendMessage: async () => map } },
  };
  sandbox.window = sandbox; sandbox.top = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src("rules.js"), sandbox);
  sandbox.ifizboxBanner = { run: (...a) => calls.push(a) };
  vm.runInContext(src("content.js"), sandbox);
  await new Promise((r) => setTimeout(r, 20));
  return { calls, loc };
}

test("first visit to a mapped page: the app opens and the banner is drawn for the way back", async () => {
  const r = await visit("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(r.loc.href, "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(r.calls.length, 1);
});

test("a page the open already ran on: the banner, and no second open", async () => {
  const href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const r = await visit(href, { store: { "ifizbox.links.tried": href } });
  assert.equal(r.loc.href, href);
  assert.equal(r.calls.length, 1);
});

test("a link within the site: the banner, no open", async () => {
  const href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const r = await visit(href, { referrer: "https://www.youtube.com/" });
  assert.equal(r.loc.href, href);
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
    const r = await visit("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(r.calls.length, 0);
    assert.equal(r.loc.href, "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ");
  } finally { if (saved === undefined) delete map.banner; else map.banner = saved; }
});
