// F611: a package from a source not added opens as a Details page before adding it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { mapResults } from "../core/canister.js";
import { compat } from "../core/compat.js";
import { canisterActions, canisterHref, canisterKey, canisterNotice, canisterPackage, openCanisterPage, ADD_SOURCE, ADD_SOURCE_AND_INSTALL,
  REFRESH_AND_INSTALL, GO_TO_SOURCES, canisterLabel, reloadCanisterPage, runCanisterAction } from "./canisterpage.js";
import { BAR_TABS, createRouter, format, parse } from "../router.js";
import { createStacks } from "../nav/stack.js";
import { back, setNavigator } from "../nav/go.js";
import { ADD_SOURCE_AND_ADD, VIEW_REPO } from "./extras.js";
import { previewOf } from "../shared-app-preview.js";

const dislike = JSON.parse(readFileSync(new URL("../core/fixtures/f305/package-dislike.json", import.meta.url), "utf8"));
const row = mapResults(dislike, { have: [] })[0];

test("the preview package carries the Canister row's facts and depiction", () => {
  const p = canisterPackage(row);
  assert.equal(p.stanza.package, row.id);
  assert.equal(p.stanza.name, row.name);
  assert.equal(p.stanza.version, row.version);
  assert.equal(p.row.key, canisterKey(row.repo));
  assert.equal(p.stanza.sileodepiction ?? null, row.sileoDepiction);
  assert.equal(p.stanza.depiction ?? null, row.htmlDepiction);
  assert.equal(p.preview.canister, row);
});

// B731: the sideload app lists only tweaks that go into an app, so their preview page doesn't say "Jailbreak only".
test("in the sideload app a tweak that goes into an app works on a phone without a jailbreak", () => {
  const phone = { ios: "27.0", jailbreak: "none" };
  const tweak = { ...row, arch: "iphoneos-arm64", section: "Tweaks", tag: "", description: "Adds PiP to YouTube" };
  assert.notEqual(compat(canisterPackage(tweak, { tweaks: true }).stanza, phone).reason, "jailbreak");
  assert.equal(compat(canisterPackage({ ...tweak, section: "Themes" }, { tweaks: true }).stanza, phone).reason, "jailbreak");
  assert.equal(compat(canisterPackage(tweak, { tweaks: false }).stanza, phone).reason, "jailbreak");
});

test("a tap keeps the preview and pushes its page on Search", () => {
  const went = [];
  openCanisterPage(row, { go: (h) => went.push(h) });
  assert.deepEqual(went, [canisterHref(row)]);
  assert.ok(previewOf(row.id, canisterKey(row.repo)));
  assert.match(went[0], /^#\/search\/package%3A/);
});

test("after a reload the page asks Canister for its row again", async () => {
  const deps = { api: { lookup: async () => dislike }, backend: { sources: async () => [] }, arch: null };
  const key = canisterKey(row.repo);
  assert.equal((await reloadCanisterPage(row.id, key, deps)).stanza.package, row.id);
  const mine = { key: "deb:x", stanza: { package: row.id } }, own = async () => mine;
  assert.notEqual(await reloadCanisterPage(row.id, key, { ...deps, own }), mine, "its source isn't added");
  const have = { ...deps, backend: { sources: async () => [{ uri: row.repo.uri }] } };
  assert.equal(await reloadCanisterPage(row.id, key, { ...have, own }), mine, "added and loaded: the source's own package");
  assert.equal((await reloadCanisterPage(row.id, key, have)).preview.canister.repo.added, true, "added, not loaded");
  assert.equal(await reloadCanisterPage(row.id, "cnstr-other", deps), null);
  assert.equal(await reloadCanisterPage(row.id, "*", deps), null);
  assert.equal(await reloadCanisterPage(row.id, key, { ...deps, api: { lookup: async () => { throw new Error("offline"); } } }), null);
});

test("the button's choices: Add Source & Install (jailbreak), Add Source & Add to App (sideload tweaks), Add Source, View Repo", () => {
  const flat = { ...row, repo: { ...row.repo, flat: true, slug: "x" } };
  assert.deepEqual(canisterActions(flat, { mode: "jailbreak", canQueue: true }), [ADD_SOURCE_AND_INSTALL, VIEW_REPO]);
  assert.deepEqual(canisterActions(flat, { mode: "site" }), [ADD_SOURCE, VIEW_REPO]);
  assert.deepEqual(canisterActions(flat, { mode: "sideload", tweaks: true }), [ADD_SOURCE_AND_ADD, VIEW_REPO]);
  assert.deepEqual(canisterActions({ ...flat, repo: { ...flat.repo, flat: false, components: [], slug: "" } }, { mode: "site" }), []);
  const suite = { ...flat, repo: { ...flat.repo, flat: false, dist: "1800", components: ["main"] } };
  assert.deepEqual(canisterActions(suite, { mode: "jailbreak", canQueue: true }), [ADD_SOURCE_AND_INSTALL, VIEW_REPO]);
  const added = { ...suite, repo: { ...suite.repo, added: true } };
  assert.deepEqual(canisterActions(added, { mode: "jailbreak", canQueue: true }), [REFRESH_AND_INSTALL]);
  assert.deepEqual(canisterActions(added, { mode: "site" }), [GO_TO_SOURCES]);
  assert.equal(canisterLabel(flat, { mode: "jailbreak", queue: true }), ADD_SOURCE);
  assert.equal(canisterLabel(added, { mode: "jailbreak", queue: true }), "Install");
  assert.equal(canisterLabel(added, { mode: "site", queue: false }), "Sources");
});

// The app's navigation without a page: the real router and stacks, wired to nav/go.js as app.js wires them.
function fakeApp(start) {
  const entries = [{ hash: start, state: null }];
  let at = 0, onHash = null;
  const win = {
    location: { get hash() { return entries[at].hash; }, set hash(h) { entries.splice(++at, Infinity, { hash: h, state: null }); onHash?.(); } },
    history: {
      get state() { return entries[at].state; },
      replaceState(state, _, hash) { entries[at] = { state, hash }; },
      back() { if (at) { at--; onHash?.(); } },
    },
    addEventListener(_, f) { onHash = f; },
  };
  const stacks = createStacks({ tabs: BAR_TABS, create: () => ({}) });
  const kinds = [];
  const router = createRouter({ win, onRoute: (route) => kinds.push(stacks.sync(route, { linked: router.linked(), over: router.wentOver() }).kind) });
  router.start();
  const below = () => stacks.below();
  setNavigator({
    go: (hash) => router.go(parse(hash)),
    goOver: (hash) => router.goOver(parse(hash), below()),
    back: () => (stacks.top().pushed ? win.history.back() : router.replace(below())),
  });
  return { stacks, kinds, top: () => format(stacks.top()), below: () => format(below()), pushed: () => stacks.top().pushed };
}

// B841: Add Source & Install on the preview page takes that page's place, so Back goes to where it was opened from, not
// to a preview still saying the source isn't added.
for (const [from, start] of [["the OpenSSH guide", "#/home/guides/openssh"], ["Search", "#/search"]]) {
  test(`after Add Source & Install, Back goes to ${from}, not the preview`, async () => {
    const app = fakeApp(start);
    globalThis.ifizboxNative = { mode: "jailbreak" };
    try {
      const flat = { ...row, repo: { ...row.repo, flat: true, added: false } };
      openCanisterPage(flat);
      const preview = app.top();
      const pkg = { key: "deb:new", stanza: { package: flat.id }, row: { name: flat.name } };
      const queued = [];
      const backend = { addSource: async () => ({ key: "deb:new" }), sources: async () => [], refreshSources: async () => [{ key: "deb:new" }],
        queue: (job) => queued.push(job) };
      const got = await runCanisterAction(flat, { showHUD: () => () => {} }, { backend, tweaks: false, kind: "trusted",
        sheet: async ({ buttons }) => buttons.indexOf(ADD_SOURCE_AND_INSTALL), catalog: { ensure: async () => {}, package: async () => pkg } });
      assert.equal(got, "queued");
      assert.equal(queued.length, 1);
      assert.match(app.top(), /package%3A/);
      assert.notEqual(app.top(), preview);
      assert.equal(app.kinds.at(-1), "replace", "the package's page takes the preview's place");
      assert.equal(app.below(), start);
      assert.equal(app.pushed(), true, "Back keeps in step with the history, as from the preview");
      back();
      assert.equal(app.top(), start);
    } finally { setNavigator(null); delete globalThis.ifizboxNative; }
  });
}

// B842: a source added from the preview page: the page is drawn again, or gives its place to the package's own page.
const unadded = { ...row, repo: { ...row.repo, flat: true, added: false } };
const uri = unadded.repo.uri;
const sheetPick = (label) => async ({ buttons }) => buttons.indexOf(label);
const quiet = { showHUD: () => () => {} };

test("after Add Source the preview is drawn again for the added source", async () => {
  const drawn = [], said = [];
  const backend = { addSource: async () => {}, sources: async () => [] };
  const deps = { backend, tweaks: false, kind: "trusted", sheet: sheetPick(ADD_SOURCE), redraw: (p) => drawn.push(p),
    alert: async (a) => said.push(a.title) };
  assert.equal(await runCanisterAction(unadded, quiet, deps), "added");
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0].preview.canister.repo.added, true);
  assert.equal(previewOf(row.id, canisterKey(row.repo)), drawn[0], "kept, so Back and forward show it too");
  assert.deepEqual(said, ["Source Added"]);
  const saved = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const text = canisterNotice(drawn[0].preview.canister, { kind: "trusted" }).textContent;
    assert.doesNotMatch(text, /haven't added/);
    assert.match(text, /one of your sources/);
  } finally { globalThis.document = saved; }
  assert.equal(canisterLabel(drawn[0].preview.canister, { mode: "site", queue: false }), "Sources");

  const failed = { ...deps, backend: { ...backend, addSource: async () => { throw new Error("no"); } } };
  assert.equal(await runCanisterAction(unadded, quiet, failed), "error");
  assert.equal(drawn.length, 1, "nothing was added");
});

function addAndAdd({ listed = true, added = true } = {}) {
  const log = [], drawn = [];
  const sources = [];
  const backend = { sources: async () => sources,
    addSource: async () => { if (!added) throw new Error("no"); sources.push({ uri }); return { key: "deb:new" }; },
    refreshSources: async () => [{ key: "deb:new" }] };
  const catalog = { ensure: async () => {}, package: async () => (listed ? { key: "deb:new", stanza: { package: row.id } } : null) };
  const run = runCanisterAction(unadded, quiet, { backend, catalog, tweaks: true, kind: "trusted", sheet: sheetPick(ADD_SOURCE_AND_ADD),
    alert: async () => {}, open: (href) => log.push(href), addToApp: async () => log.push("addToApp"), changed: () => {},
    redraw: (p) => drawn.push(p) });
  return { run, log, drawn };
}

test("Add Source & Add to App opens the added source's page in the preview's place, then adds", async () => {
  const { run, log, drawn } = addAndAdd();
  assert.equal(await run, "added");
  assert.deepEqual(log, [format({ tab: "sources", path: ["deb:new", `package:${row.id}`] }), "addToApp"]);
  assert.equal(drawn.length, 0);
});

test("Add Source & Add to App with no page to open draws the preview again only if the source was added", async () => {
  const missing = addAndAdd({ listed: false });
  assert.equal(await missing.run, "missing");
  assert.equal(missing.drawn[0].preview.canister.repo.added, true);
  assert.equal(missing.drawn[0].preview.canister.missing, true);
  const refused = addAndAdd({ added: false });
  assert.equal(await refused.run, "error");
  assert.equal(refused.drawn.length, 0);
});

test("the page says where the package is, that it isn't added, and warns about an Unknown repo", () => {
  const saved = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const known = canisterNotice(row, { kind: "trusted" }).textContent;
    assert.match(known, new RegExp(`${row.name} is in ${row.repo.name}, which you haven't added\\.`));
    assert.doesNotMatch(known, /hasn't checked/);
    assert.match(canisterNotice(row, { kind: "unknown" }).textContent, /hasn't checked this repo/);
  } finally { globalThis.document = saved; }
});
