// B821: in the sideload app an added APT source's catalog holds only the tweaks that can go into an app, so a row of
// its repo's All Packages (screens/findmore.js) for any other package opens a page made from the row itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, memStorage, tick } from "../fakes.test-helper.js";

globalThis.localStorage = memStorage();
globalThis.document = fakeDocument();
document.head ??= { append() {} };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.fetch = async () => { throw new Error("offline"); };
globalThis.ifizboxNative = { mode: "sideload" };
const browse = await import("./browse.js");
const findmore = await import("./findmore.js");
const { canisterKey } = await import("./canisterpage.js");
const { mapRepos, mapRepoPackages } = await import("../core/canister.js");
const { catalog } = await import("../catalog.js");
const { getBackend } = await import("../backend.js");
const { pageHandle } = await import("../nav/go.js");
const { parse } = await import("../router.js");

const json = { data: { id: "bigboss", slug: "bigboss", name: "BigBoss", uri: "https://bigboss.example/", suite: "./", quality: 3, package_count: 2 } };
const repo = (added) => mapRepos(json, { have: added ? [{ uri: "https://bigboss.example/" }] : [] })[0];
const raw = (package_id, name, description) => ({ package_id, name, description, version: "1", architecture: "iphoneos-arm64", section: "Tweaks" });
// The repo's page keeps the repo (remember) before its lists are drawn.
const rows = (r) => mapRepoPackages({ data: [raw("com.x.emu", "A2600 Emu", "An emulator of the Atari 2600"), raw("com.x.yt", "Tube Plus", "More for YouTube")] },
  findmore.remember(r));

// The catalog of the added source, as Lite loads it: the injectable tweak alone.
const tube = (key) => ({ key, row: { id: "com.x.yt", name: "Tube Plus", version: "1" }, others: [],
  stanza: { package: "com.x.yt", name: "Tube Plus", version: "1", injectable: true, description: "From the catalog" } });

// Opens `href` as app.js does, with a nav bar holding the Install button. -> { body, button }
async function open(href, { key, found = () => null, loaded = true }) {
  const was = { ensure: catalog.ensure, partial: catalog.partial, status: catalog.status };
  const backend = getBackend();
  const sources = backend.sources;
  catalog.ensure = async () => {};
  catalog.status = () => (loaded ? { count: 1, error: null } : null);
  catalog.partial = { ...was.partial, package: async (id) => found(id), history: async () => null, deps: async () => null,
    installed: async () => [], list: async () => [] };
  backend.sources = async () => (key ? [{ key, uri: "https://bigboss.example/", name: "BigBoss" }] : []);
  const route = parse(href);
  const button = document.createElement("button");
  button.textContent = browse.nav(route).right.label;
  const body = fakePage();
  pageHandle({ querySelector: () => null, querySelectorAll: () => [button], classList: button.classList }, body);
  try {
    await browse.render(body, route, { go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {} });
    for (let i = 0; i < 5; i++) await tick();
    return { body, button };
  } finally {
    Object.assign(catalog, was);
    backend.sources = sources;
  }
}

test("B821: an added source's package the catalog left out opens its page: needs a jailbreak, no Install", async () => {
  const r = repo(true);
  const [emu] = rows(r);
  const { body, button } = await open(findmore.packageHref(emu), { key: r.key });
  assert.doesNotMatch(body.textContent, /Package not found/);
  assert.match(body.textContent, /A2600 Emu/);
  assert.match(body.textContent, /An emulator of the Atari 2600/);
  assert.match(body.textContent, /A2600 Emu needs a jailbreak/);
  assert.doesNotMatch(body.textContent, /haven't added/);
  assert.equal(button.hidden, true);
});

test("B821: an injectable one still opens the catalog's page, with Add to App", async () => {
  const r = repo(true);
  const [, yt] = rows(r);
  const { body, button } = await open(findmore.packageHref(yt), { key: r.key, found: () => tube(r.key) });
  assert.match(body.textContent, /From the catalog/);
  assert.doesNotMatch(body.textContent, /needs a jailbreak|haven't added/);
  assert.equal(button.textContent, browse.ADD_TO_APP);
  assert.ok(!button.hidden);
});

// com.hackthatifone.101springboard: nothing in its row rules it out, its Depends does (the catalog left it out).
test("B821: a left-out package whose row looks like a tweak for apps still says it needs a jailbreak", async () => {
  const r = repo(true);
  const [, yt] = rows(r);
  const { body, button } = await open(findmore.packageHref(yt), { key: r.key });
  assert.match(body.textContent, /Tube Plus needs a jailbreak/);
  assert.equal(button.hidden, true);
});

test("B821: from a source that didn't load, one that looks like a tweak for apps says Refresh Sources", async () => {
  const r = repo(true);
  const [, yt] = rows(r);
  const { body, button } = await open(findmore.packageHref(yt), { key: r.key, loaded: false });
  assert.match(body.textContent, /Refresh Sources/);
  assert.doesNotMatch(body.textContent, /needs a jailbreak/);
  assert.equal(button.hidden, true);
});

test("B821: a source not added is unchanged: which you haven't added, Add Source", async () => {
  const r = repo(false);
  const [emu] = rows(r);
  const href = findmore.packageHref(emu);
  assert.ok(href.includes(canisterKey(r)));
  const { body, button } = await open(href, {});
  assert.match(body.textContent, /which you haven't added/);
  assert.equal(button.textContent, "Add Source");
  assert.ok(!button.hidden);
});

test("B821: the not-found page has no Install button", async () => {
  const { body, button } = await open("#/sources/deb%3Ax/package%3Acom.x.gone", { key: "deb:x" });
  assert.match(body.textContent, /Package not found/);
  assert.equal(button.hidden, true);
});
