// F611: a package from a source not added opens as a Details page before adding it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { mapResults } from "../core/canister.js";
import { canisterActions, canisterHref, canisterKey, canisterNotice, canisterPackage, openCanisterPage, ADD_SOURCE, ADD_SOURCE_AND_INSTALL } from "./canisterpage.js";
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

test("a tap keeps the preview and pushes its page on Search", () => {
  const went = [];
  openCanisterPage(row, { go: (h) => went.push(h) });
  assert.deepEqual(went, [canisterHref(row)]);
  assert.ok(previewOf(row.id, canisterKey(row.repo)));
  assert.match(went[0], /^#\/search\/package%3A/);
});

test("the button's choices: Add Source & Install (jailbreak), Add Source & Add to App (sideload tweaks), Add Source, View Repo", () => {
  const flat = { ...row, repo: { ...row.repo, flat: true, slug: "x" } };
  assert.deepEqual(canisterActions(flat, { mode: "jailbreak", canQueue: true }), [ADD_SOURCE_AND_INSTALL, VIEW_REPO]);
  assert.deepEqual(canisterActions(flat, { mode: "site" }), [ADD_SOURCE, VIEW_REPO]);
  assert.deepEqual(canisterActions(flat, { mode: "sideload", tweaks: true }), [ADD_SOURCE_AND_ADD, VIEW_REPO]);
  assert.deepEqual(canisterActions({ ...flat, repo: { ...flat.repo, flat: false, slug: "" } }, { mode: "site" }), []);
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
