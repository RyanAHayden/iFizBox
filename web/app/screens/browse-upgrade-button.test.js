// F504: which package pages show the blue Upgrade (and the Modify icon beside it).
import test from "node:test";
import assert from "node:assert/strict";
import { upgradeShown } from "./browse.js";

const page = (versions, stanza = { kind: "apt", package: "x" }) => ({ pkg: { stanza }, history: { versions }, id: "x" });

test("an installed package with a newer version shows Upgrade", () => {
  assert.equal(upgradeShown(page([{ keys: ["a"] }, { installed: true, keys: [] }])), true);
});
test("installed and up to date: plain Modify", () => {
  assert.equal(upgradeShown(page([{ installed: true, keys: ["a"] }, { keys: ["b"] }])), false);
});
test("not installed: Install", () => {
  assert.equal(upgradeShown(page([{ keys: ["a"] }])), false);
});
test("an app (ipa) never does here", () => {
  assert.equal(upgradeShown(page([{ keys: ["a"] }, { installed: true, keys: [] }], { kind: "ipa" })), false);
});
test("no page, no Upgrade", () => {
  assert.equal(upgradeShown(undefined), false);
});

// B580: the blue Upgrade / Re-sign tap queues the normal way (Confirm opens); the hold stays quiet.
import { upgradeOrInstallTap, installHold } from "./browse.js";
import { setAppResign } from "./altstore.js";
import { format } from "../router.js";

const ROUTE = { tab: "sources", path: ["src1", "package:com.ex.tweak"] };
const UPGRADE = { kind: "deb", versions: [{ version: "3.0", keys: ["src1"] }, { version: "2.0", keys: [], installed: true }] };
const mk = (stanza, history, body = { isConnected: true }) => {
  const adds = [], bars = [];
  const q = { adds, get: () => null, add: (j, o) => { adds.push([j, o]); }, restore() {} };
  const p = { id: "com.ex.tweak", pkg: { key: "src1", stanza, row: { name: "Tweak" } }, source: null, history, body };
  return { adds, bars, opts: { pages: new Map([[format(ROUTE), p]]), mode: "jailbreak", queue: q, undo: (b) => bars.push(b), options: async () => {} } };
};

test("B580: Upgrade tap on a package adds non-quiet (Confirm opens), no undo bar; the hold is quiet", async () => {
  const tap = mk({ package: "com.ex.tweak", version: "3.0" }, UPGRADE);
  assert.equal(await upgradeOrInstallTap(ROUTE, "btn", tap.opts), "queued");
  assert.equal(tap.adds.length, 1);
  assert.notEqual(tap.adds[0][1]?.quiet, true);
  assert.deepEqual(tap.bars, []);
  const hold = mk({ package: "com.ex.tweak", version: "3.0" }, UPGRADE);
  assert.equal(await installHold(ROUTE, "btn", hold.opts), "queued");
  assert.deepEqual(hold.adds[0][1], { quiet: true });
  assert.equal(hold.bars.length, 1);
});

test("B580: Re-sign tap adds non-quiet; the hold is quiet", async () => {
  const body = { isConnected: true };
  setAppResign(body, { id: "app1", name: "App" });
  const mkApp = () => {
    const adds = [], bars = [];
    const jobs = { get: () => undefined, add: (j, o) => { adds.push([j, o]); } };
    const t = mk({ kind: "ipa", package: "x" }, null, body);
    return { adds, bars, opts: { ...t.opts, appJobs: jobs, undo: (b) => bars.push(b) } };
  };
  const tap = mkApp();
  assert.equal(await upgradeOrInstallTap(ROUTE, "btn", tap.opts), "queued");
  assert.notEqual(tap.adds[0][1]?.quiet, true);
  assert.deepEqual(tap.bars, []);
  const hold = mkApp();
  assert.equal(await installHold(ROUTE, "btn", hold.opts), "queued");
  assert.deepEqual(hold.adds[0][1], { quiet: true });
});

// B581: the nav's own word button orders after every icon by CSS alone, not by a class added once
// (decorateUpgrade drops nav-after-icon; a button redrawn after addNavIcon never had it).
import { readFileSync } from "node:fs";
test("B581: the word button orders last without needing nav-after-icon", () => {
  const css = readFileSync(new URL("../style.css", import.meta.url), "utf8");
  assert.match(css, /\.nav-right > \.bar-button:not\(\.nav-icon-left\):not\(\.share-button\)\s*\{[^}]*order:\s*2/);
});

// B599: in the sideload (Lite) build the app queue's add opens no Confirm by itself (queueApp does), so the blue
// Upgrade / Re-sign tap goes through queueApp; the hold stays a quiet add.
test("B599: Lite Re-sign tap opens Confirm through queueApp; the hold adds quietly", async () => {
  const body = { isConnected: true };
  setAppResign(body, { id: "app1", name: "App" });
  const mkApp = () => {
    const adds = [], opened = [];
    const jobs = { get: () => undefined, add: (j, o) => { adds.push([j, o]); } };
    const t = mk({ kind: "ipa", package: "x" }, null, body);
    return { adds, opened, opts: { ...t.opts, mode: "sideload", appJobs: jobs, addApp: (j, o) => { opened.push([j, o]); } } };
  };
  const tap = mkApp();
  assert.equal(await upgradeOrInstallTap(ROUTE, "btn", tap.opts), "queued");
  assert.equal(tap.opened.length, 1);
  assert.equal(tap.adds.length, 0);
  const hold = mkApp();
  assert.equal(await installHold(ROUTE, "btn", hold.opts), "queued");
  assert.equal(hold.opened.length, 0);
  assert.deepEqual(hold.adds[0][1], { quiet: true });
});
