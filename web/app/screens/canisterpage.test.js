// F611: a package from a source not added opens as a Details page before adding it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { mapResults } from "../core/canister.js";
import { compat } from "../core/compat.js";
import { canisterActions, canisterHref, canisterKey, canisterNotice, canisterPackage, openCanisterPage, ADD_SOURCE, ADD_SOURCE_AND_INSTALL,
  REFRESH_AND_INSTALL, GO_TO_SOURCES, canisterLabel, reloadCanisterPage } from "./canisterpage.js";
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
