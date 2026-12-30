// B807c: a button that starts something slow takes one tap at a time: two quick taps start it once, and once it has
// ended (done, failed or cancelled) the next tap works.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeNative } from "../fakes.test-helper.js";
import { oneAtATime, tapBusy } from "./tapguard.js";

const saved = { native: globalThis.ifizboxNative, document: globalThis.document, fetch: globalThis.fetch,
  location: globalThis.location, raf: globalThis.requestAnimationFrame };
globalThis.location ??= { hash: "" };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.document = fakeDocument();
afterEach(() => {
  if (saved.native === undefined) delete globalThis.ifizboxNative; else globalThis.ifizboxNative = saved.native;
  globalThis.fetch = saved.fetch;
  globalThis.document = fakeDocument();
});

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
// Taps the button labelled `label` on whatever sheet or alert is up.
async function press(label) {
  const b = document.body.querySelectorAll("button").findLast((n) => n.textContent === label);
  assert.ok(b, `no ${label} button up`);
  await settle();
  b.click();
  await settle();
}
// The slow thing a button starts: counts its starts; end() and fail() finish every one still going.
function slow() {
  const open = [];
  const s = () => new Promise((ok, no) => { s.starts++; open.push({ ok, no }); });
  s.starts = 0;
  s.end = async (v) => { for (const p of open.splice(0)) p.ok(v); await settle(); };
  s.fail = async () => { for (const p of open.splice(0)) p.no(new Error("no")); await settle(); };
  return s;
}
// Two quick taps start it once; after it ends the next tap starts it again.
async function onceThenAgain(tap, s, { end } = {}) {
  tap(); tap();
  await settle();
  assert.equal(s.starts, 1, "two quick taps");
  await s.end(end);
  tap();
  await settle();
  assert.equal(s.starts, 2, "a later tap");
  await s.end(end);
}

test("the wrapper frees its key when the run fails", async () => {
  const s = slow();
  const tap = () => oneAtATime("k", s).catch(() => "failed");
  tap(); tap();
  assert.equal(s.starts, 1);
  assert.equal(tapBusy("k"), true);
  await s.fail();
  assert.equal(tapBusy("k"), false);
});

const { installRows } = await import("../screens/altstore.js");
const V = { version: "1.2", downloadURL: "https://example.com/Delta.ipa" };
const rowsFor = (opts, queue = null) => installRows(V, null, () => {}, () => {}, queue, "Delta",
  { site: false, jailbreak: false, guest: false, ...opts }).rows;

test("app page Install: queued once", async () => {
  const s = slow();
  const rows = () => rowsFor({ custom: false }, s);
  const install = rows().find((r) => r.label === "Install");
  await onceThenAgain(() => install.onClick(), s, { end: true });
  // the page draws its rows again while one is busy: the new row knows
  install.onClick();
  rows().find((r) => r.label === "Install").onClick();
  await settle();
  assert.equal(s.starts, 3);
  await s.end(true);
});

test("app page Custom Install: one look", async () => {
  const s = slow();
  const row = rowsFor({ custom: true, customize: s }).find((r) => r.label === "Custom Install");
  await onceThenAgain(() => row.onClick(), s);
});

const { signSheetButtons } = await import("../signing-sheet.js");

test("Sign Options' Install: prepared and signed once", async () => {
  const s = slow();
  const doc = fakeDocument();
  const { install } = signSheetButtons({ box: doc.createElement("div"), doc, onInstall: s, onCancel: () => {} });
  await onceThenAgain(() => install.click(), s);
});

const { signAndInstall } = await import("../signing/install.js");
const { overSiteLimit } = await import("../core/websign.js");

test("website Install (app page, Home, Settings): one signing run", async () => {
  delete globalThis.ifizboxNative;
  const size = 50e9;
  assert.equal(overSiteLimit(size), true);
  // over the cap: the signer answers with its Too Big alert, which is what counts the runs
  const url = "https://example.com/Big.ipa";
  const alerts = () => document.body.children.filter((n) => /alert/.test(n.className)).length;
  signAndInstall({ url, name: "Big", size }).catch(() => {});
  signAndInstall({ url, name: "Big", size }).catch(() => {});
  await settle();
  assert.equal(alerts(), 1);
});

const browse = await import("../screens/browse.js");
const { navHooks } = await import("../screens/altstore.js");

test("Custom Install whose install throws still ends, so its row is free again", async () => {
  const { inspectAndInstall } = await import("../signing-sheet.js");
  const native = fakeNative({ "signing.inspect": { app: { name: "App", bundleId: "com.example.app" }, token: "t" } });
  const sheet = (_info, { onSign }) => { setTimeout(() => onSign({ removeExtensions: [] }).catch(() => {}), 0); return () => {}; };
  const done = inspectAndInstall({ url: "https://example.com/App.ipa" },
    { native, hud: () => ({ set() {}, hide() {} }), sheet, install: async () => { throw new Error("broke"); } });
  const end = await Promise.race([done.then(() => "ok", () => "failed"), new Promise((r) => setTimeout(r, 500, "never"))]);
  assert.equal(end, "failed");
});

test("Version History row: one run", async () => {
  const s = slow();
  const cell = browse.versionCell({ label: "Version 1.0", onClick: s });
  await onceThenAgain(() => cell.querySelector(".version-go").click(), s);
});

test("Add Tweaks' Install: one job built", async () => {
  const s = slow();
  const target = { bundleId: "com.example.app", name: "App" };
  const queue = { get: () => null, list: () => [], subscribe: () => () => {} };
  const store = { all: async () => { throw new Error("none"); }, get: async () => { throw new Error("none"); } };
  const tap = () => browse.tapAddTweaksInstall(target, { queue, store, alert: s, running: () => true }).catch(() => {});
  await onceThenAgain(tap, s);
});

test("package page's gear: one sheet", async () => {
  delete globalThis.ifizboxNative;
  const s = slow();
  const body = document.createElement("div");
  document.body.append(body);
  document.body.connected = true;
  const page = { body, id: "p", source: null, pkg: { stanza: { kind: "deb", package: "p" }, row: {} },
    history: { kind: "deb", versions: [{ keys: ["a"], version: "2" }, { keys: [], installed: true, version: "1" }] } };
  let reads = 0;
  Object.defineProperty(page, "source", { get: () => { reads++; return null; } });
  page.route = { tab: "sources", path: ["package:p"] };
  const at = (await import("../router.js")).format(page.route);
  browse.packagePages.set(at, page);
  const bar = document.createElement("div");
  const b = document.createElement("button");
  b.textContent = "Modify";
  bar.append(b);
  // the nav bar isn't drawn here: the gear is taken as it is made
  const made = [];
  const create = document.createElement;
  document.createElement = (tag) => { const n = create.call(document, tag); made.push(n); return n; };
  navHooks.decorate(body, b);
  document.createElement = create;
  const gear = made.find((n) => n.classList.contains("modify-icon-button"));
  assert.ok(gear, "the gear is there");
  gear.click(); gear.click();
  assert.equal(reads, 1, "two quick taps");
  await settle();
  await press("Cancel"); // the sheet it opened: cancelling frees the gear
  gear.click();
  assert.equal(reads, 2, "a later tap");
  await settle();
  await press("Cancel");
  browse.packagePages.delete(at);
});

const myipas = await import("../screens/myipas.js");
const { appQueue } = await import("../app-queue.js");
const { MYIPAS } = myipas;

test("My IPAs' Choose from Files: the picker once", async () => {
  const s = slow();
  globalThis.ifizboxNative = fakeNative({ "library.pick": s });
  const row = myipas.addGroups(false, { jailbreak: false }).flatMap((g) => g.rows).find((r) => r.label === "Choose from Files");
  await onceThenAgain(() => row.onClick(), s, { end: { ipas: [], files: [] } });
});

// An IPA's page over a fake library, drawn (which is how the screen learns the entry).
async function ipaPage(t, answers, entry, { options = false } = {}) {
  const native = fakeNative({ "library.list": () => ({ ipas: [structuredClone(entry)], identity: true }), "signing.status": {}, ...answers });
  globalThis.ifizboxNative = native;
  const route = { tab: "installed", path: [MYIPAS, `ipa:${entry.file}`, ...(options ? ["options"] : [])] };
  const body = document.createElement("div");
  document.body.append(body);
  await myipas.render(body, route);
  await settle();
  return { native, route, body };
}
const ipa = (file, more = {}) => ({ file, name: "Kept", bundleId: "com.example.kept", version: "1.0", size: 10, signed: null, ...more });

test("My IPAs' Install (nav bar): checked and queued once", async (t) => {
  const { route } = await ipaPage(t, {}, ipa("Once.ipa"));
  const s = slow();
  globalThis.fetch = s; // the Signing Server's answer, waited for before anything changes
  const { right } = myipas.nav(route);
  right.onClick({}); right.onClick({});
  await settle();
  assert.equal(s.starts, 1, "two quick taps");
  await s.end({ ok: true }); // queued
  right.onClick({}); // Confirm is still coming up: not the Clear sheet over it
  await settle();
  assert.equal(document.body.querySelectorAll("button").filter((n) => n.textContent === "Clear").length, 0);
  appQueue.clearAll();
  await new Promise((r) => setTimeout(r, 400));
  right.onClick({});
  await settle();
  assert.equal(s.starts, 2, "a later tap");
  await s.end({ ok: true });
  appQueue.clearAll();
});

test("Save Signed IPA: one export", async (t) => {
  const s = slow();
  const signed = { at: "2026-12-01T00:00:00Z", bundleId: "com.example.kept" };
  const { body } = await ipaPage(t, { "library.export": s }, ipa("Save.ipa", { bundleId: "", signed }));
  const row = body.querySelectorAll(".cell").find((c) => c.querySelector(".cell-label")?.textContent === "Save Signed IPA");
  await onceThenAgain(() => row.querySelector(".cell-inner").click(), s);
});

test("Sign Options' Save: saved once", async (t) => {
  const s = slow();
  const { route } = await ipaPage(t, { "library.options": s }, ipa("Options.ipa"), { options: true });
  const { right } = myipas.nav(route);
  const tap = () => right.onClick({});
  tap(); tap();
  await settle();
  assert.equal(s.starts, 1, "two quick taps");
  await s.fail();
  await press("OK"); // Can't Save: the button is free once it is closed
  tap();
  await settle();
  assert.equal(s.starts, 2, "a later tap");
  await s.end({});
});

test("Modify on an installed app's Details: one look, one sheet", async () => {
  const s = slow();
  const { appSheet } = await import("../screens/installed.js");
  const r = { id: "com.example.app", name: "App", version: "1", signed: { bundleId: "com.example.app" } };
  await onceThenAgain(() => appSheet(r, { mode: "sideload", findIpa: s, sheet: async () => -1 }), s, { end: null });
});

test("Wish List Install: each pick queued once", async () => {
  const s = slow();
  const { installWishPicked, pageStates } = await import("../screens/installed.js");
  const view = pageStates().wish;
  const tap = () => { view.rows = [{ id: "a", name: "A" }]; view.selected = new Set(["a"]); return installWishPicked(view, { add: () => {}, open: () => {}, version: s }); };
  await onceThenAgain(tap, s, { end: "1.0" });
});

const changes = await import("../screens/changes.js");

test("Upgrade All: each upgrade looked up once", async () => {
  const s = slow();
  const rows = [{ id: "com.example.app", version: "2", name: "App", kind: "ipa" }];
  await onceThenAgain(() => changes.queueAll(rows, [], { add: () => {}, pkgOf: s }), s, { end: null });
});

test("Upgrade All in the jailbreak app: apt's jobs queued once", async () => {
  const s = slow();
  const jobs = [];
  const rows = [{ id: "a", version: "2" }, { id: "com.example.app", version: "2", remembered: true }];
  await onceThenAgain(() => changes.upgradeAllJailbreak(rows, null, { queue: (j) => jobs.push(j), pkgOf: s, apps: { add: (j) => j } }), s, { end: null });
  assert.equal(jobs.length, 2);
});

test("Re-sign All: queued once", async () => {
  const { queueResignAll } = await import("../screens/signed-apps.js");
  const adds = [];
  const rows = [{ bundleId: "com.example.app", name: "App" }];
  const add = (j) => adds.push(j);
  await Promise.all([queueResignAll(rows, { add }), queueResignAll(rows, { add })]);
  assert.equal(adds.length, 1);
  await queueResignAll(rows, { add });
  assert.equal(adds.length, 2);
});
