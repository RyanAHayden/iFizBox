// B680a: the preview page made of a shared link's own words. B823: Install on a previewed app saves its source only
// once the app is installed.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeIndexedDB, memStorage, fakeDocument } from "./fakes.test-helper.js";
import { linkPreviewApp, readPreviewApp, previewOf, settlePreview } from "./shared-app-preview.js";
import { appJob, createAppQueue } from "./core/appqueue.js";
import { untrustedJobs, loadTrusted } from "./core/trust.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => null, text: async () => "" });

const SRC = "https://www.fastsign.dev/apps.json";

const UNKNOWN = "https://made-up.test/apps.json";
const APPS = JSON.stringify({ name: "Made Up", apps: ["tube", "pipe"].map((n) => ({ name: n, bundleIdentifier: `com.x.${n}`,
  developerName: "D", versions: [{ version: "1.0", date: "2026-01-01", size: 1000, downloadURL: `https://made-up.test/${n}.ipa` }] })) });
const added = [];
const { getBackend } = await import("./backend.js");
const backend = getBackend();
backend.sources = async () => added.map((uri) => ({ key: `alt:${uri}`, uri }));
backend.addSource = async (input) => { // an app source comes as altstore://source?url=…
  const u = new URL(input).searchParams.get("url") ?? input;
  if (added.includes(u)) return { alreadyAdded: true };
  added.push(u);
  return { uri: u };
};
const { askSource } = await import("./screens/manage.js");
const { runAppQueue, runAppQueueRun } = await import("./screens/queue.js");
const { apps } = await import("./core/installed.js");

const trusted = () => loadTrusted(localStorage);
const untouched = () => { assert.deepEqual(added, []); assert.deepEqual(trusted(), []); };
// Install on the page of `id`, the alerts answered by their button's words
async function install(queue, id, buttons = ["Add & Trust"]) {
  const pkg = await readPreviewApp({ id, source: UNKNOWN }, { text: async () => APPS });
  const asked = [];
  const alert = async (a) => { asked.push(a.title); return { index: a.buttons.indexOf(buttons.shift()) }; };
  const ok = await settlePreview(pkg, undefined, { queue, ask: (url) => askSource(url, { alert }) });
  if (ok) queue.add(appJob(pkg, { mode: "sideload" }));
  return { ok, asked, pkg };
}
const run = (queue, extra) => runAppQueue(queue.list(), { queue, ready: async () => true, recount: async () => {},
  installedIds: async (j) => j, ...extra });

test("B823: Add & Trust then Confirm's Cancel (or Clear) adds and trusts nothing", async () => {
  const queue = createAppQueue();
  const { ok, asked, pkg } = await install(queue, "com.x.tube");
  assert.equal(ok, true);
  assert.deepEqual(asked, ["Unknown Source"]);
  assert.ok(pkg.preview, "still a preview");
  untouched();
  queue.clearAll();
  untouched();
});

test("B823: Cancel on Unknown Source queues nothing", async () => {
  const queue = createAppQueue();
  assert.equal((await install(queue, "com.x.tube", ["Cancel"])).ok, false);
  assert.equal(queue.size, 0);
  untouched();
});

test("B823: a failed install adds nothing", async () => {
  const queue = createAppQueue();
  await install(queue, "com.x.tube");
  await run(queue, { install: async () => false });
  untouched();
});

test("B823: a run whose row ends cancelled adds nothing", async () => {
  const saved = globalThis.document;
  globalThis.document = fakeDocument();
  try {
    const queue = createAppQueue();
    await install(queue, "com.x.tube");
    const { runAppRun } = await import("./screens/apprun.js");
    const closers = [];
    const page = { line() {}, status() {}, progress() {}, pane: (n) => n, view() {}, segmented: () => ({ select() {} }), filter() {},
      bar() {}, reopen() {}, finish() {}, onClose: (f) => closers.push(f), close: async () => { for (const f of closers.splice(0)) f(); } };
    const lanes = { sign: async () => ({ token: "t", bundleId: "com.x.tube" }), discard: () => {},
      install: async () => { throw new Error("cancelled"); } };
    const doc = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
    const r = await runAppQueueRun(queue.list(), { queue, ready: async () => true, recount: async () => {}, installedIds: async (j) => j,
      lanes, keep: () => {}, run: (jobs, o) => runAppRun(jobs, { ...o, lanes, open: () => page, doc, isInstalled: async () => ({}) }) });
    assert.notEqual(r.rows[0].state, "installed");
    untouched();
    await page.close(); // the run is over: the next one may start
  } finally {
    globalThis.document = saved;
  }
});

test("B823: a queued app isn't asked about again, and an untrusted source agreed to counts as trusted", async () => {
  const queue = createAppQueue();
  await install(queue, "com.x.tube");
  assert.deepEqual(untrustedJobs(queue.list(), { trusted: [] }), []);
  const again = await install(queue, "com.x.tube", []);
  assert.deepEqual([again.ok, again.asked], [true, []]);
});

test("B823: an install that lands adds the source once, trusts it, and the record names it", async () => {
  const queue = createAppQueue();
  await install(queue, "com.x.tube");
  await install(queue, "com.x.pipe");
  assert.equal(await run(queue, { install: async () => true }), 2);
  assert.deepEqual(added, [UNKNOWN]);
  assert.deepEqual(trusted(), ["made-up.test"]);
  const records = await (await apps()).all();
  assert.deepEqual(records.map((r) => r.key), [`alt:${UNKNOWN}`, `alt:${UNKNOWN}`]);
  const later = await install(queue, "com.x.tube", []);
  assert.deepEqual([later.asked, later.pkg.preview], [[], undefined], "in the list now: an ordinary page");
});

test("the link's name and icon make the page; the source's host is the author; no download", async () => {
  const p = await linkPreviewApp({ id: "com.x.y", source: SRC, name: "Fast", icon: "https://i.example/i.png" });
  assert.equal(p.stanza.name, "Fast");
  assert.equal(p.stanza.iconUrl, "https://i.example/i.png");
  assert.equal(p.stanza.author, "fastsign.dev");
  assert.equal(p.stanza.downloadURL, undefined);
  assert.equal(previewOf("com.x.y", p.key), p);
});

test("no name: the App Store's, else the bundle ID; no icon: none", async () => {
  const a = await linkPreviewApp({ id: "com.a.b", source: SRC }, { lookup: async () => ({ trackName: "Store Name" }) });
  assert.equal(a.stanza.name, "Store Name");
  assert.ok(!a.stanza.iconUrl);
  const b = await linkPreviewApp({ id: "com.c.d", source: SRC }, { lookup: async () => { throw new Error("offline"); } });
  assert.equal(b.stanza.name, "com.c.d");
});

test("Install on it offers the source and stays on the page", async () => {
  const p = await linkPreviewApp({ id: "com.x.z", source: SRC, name: "Z" });
  const urls = [];
  assert.equal(await settlePreview(p, async (u) => { urls.push(u); return { key: "k" }; }), false);
  assert.deepEqual(urls, [SRC]);
  assert.equal(await settlePreview(p, async () => null), false);
});
