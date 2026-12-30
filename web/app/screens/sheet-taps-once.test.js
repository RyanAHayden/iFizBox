// B814: the minor sheet and alert buttons take one tap at a time: two quick taps open one sheet, alert or share
// sheet, and a tap after it closes opens it again.
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakeNative } from "../fakes.test-helper.js";

const saved = { native: globalThis.ifizboxNative, location: globalThis.location, image: globalThis.Image,
  navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), createURL: URL.createObjectURL };
globalThis.location ??= { hash: "", search: "", hostname: "localhost", protocol: "https:" };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.Image = class { constructor() { return document.createElement("img"); } };
globalThis.document = fakeDocument();

// A download revokes its URL a minute later: that timer must not keep the run waiting.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...rest) => {
  const t = realTimeout(f, ms, ...rest);
  if (ms >= 5000) t.unref?.();
  return t;
};
let downloads = 0;
URL.createObjectURL = () => { downloads++; return "blob:test"; };
const setNavigator = (value) => Object.defineProperty(globalThis, "navigator", { value, configurable: true });

const { reviewsTab } = await import("./reviews.js");
const { logsPage } = await import("./queue.js");
const manage = await import("./manage.js");
const home = await import("./home.js");
const { showAlert } = await import("../nav/alert.js");
const { getBackend } = await import("../backend.js");
getBackend().sources = async () => [{ key: "a", uri: "https://repo.test/", name: "Repo" }];

beforeEach(() => {
  globalThis.document = fakeDocument();
  delete globalThis.ifizboxNative;
  setNavigator({ userAgent: "test" });
  downloads = 0;
});
after(() => {
  if (saved.native === undefined) delete globalThis.ifizboxNative; else globalThis.ifizboxNative = saved.native;
  globalThis.location = saved.location;
  globalThis.Image = saved.image;
  Object.defineProperty(globalThis, "navigator", saved.navigator);
  URL.createObjectURL = saved.createURL;
});

const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const buttons = (n) => n.querySelectorAll("button");
const button = (n, text) => buttons(n).find((b) => b.textContent === text);
const up = (cls) => document.body.querySelectorAll(`.${cls}`);
async function press(label) {
  button(document.body, label).click();
  await settle();
}
const twice = async (b) => { b.click(); b.click(); await settle(); };
// A share call that stays open until end(), as a share sheet does.
function slow() {
  const open = [];
  const s = () => new Promise((ok) => { s.starts++; open.push(ok); });
  s.starts = 0;
  s.end = async (v) => { for (const ok of open.splice(0)) ok(v); await settle(); };
  return s;
}

test("Write a Review: one sheet, and again once it is cancelled", async () => {
  const api = { list: async () => ({ enabled: true, average: 0, count: 0, histogram: [0, 0, 0, 0, 0], reviews: [], more: false, mine: null }) };
  const pane = document.createElement("div");
  await reviewsTab(pane, { id: "com.example.app", api });
  const write = button(pane, "Write a Review");
  await twice(write);
  assert.equal(up("review-sheet").length, 1, "two quick taps");
  await press("Cancel");
  assert.equal(up("review-sheet").length, 0);
  write.click();
  await settle();
  assert.equal(up("review-sheet").length, 1, "a later tap");
  await press("Cancel");
});

const logs = { list: () => [], get: () => null };
const shareRow = () => logsPage(undefined, () => {}, { logs }).querySelector(".share-logs button");

test("Share All Logs: one share sheet, and again once it closes", async () => {
  const s = slow();
  globalThis.ifizboxNative = fakeNative({ "app.shareLog": s, "app.log": { text: "" } });
  const row = shareRow();
  await twice(row);
  assert.equal(s.starts, 1, "two quick taps");
  await s.end({ shared: true });
  shareRow().click(); // the page draws its rows again while a run goes
  await settle();
  assert.equal(s.starts, 2, "a later tap");
  await s.end({ shared: false });
});

test("Download All Logs on the website: one file for a double tap", async () => {
  const row = shareRow();
  row.click();
  await sleep(150); // a double tap's gap: the first download has long ended
  row.click();
  await settle();
  assert.equal(downloads, 1, "two quick taps");
  await sleep(1100);
  row.click();
  await settle();
  assert.equal(downloads, 2, "a later tap");
  await sleep(1100);
});

function ioRow(label) {
  const body = document.createElement("div");
  manage.render(body, { tab: "sources", path: ["manage", "io"] }, {});
  return buttons(body).find((b) => b.textContent === label);
}

for (const label of ["Share List", "Save as File"]) {
  test(`${label}: one share sheet, and again once it closes`, async () => {
    const s = slow();
    setNavigator({ share: s, canShare: () => true });
    const row = ioRow(label);
    await twice(row);
    assert.equal(s.starts, 1, "two quick taps");
    await s.end();
    row.click();
    await settle();
    assert.equal(s.starts, 2, "a later tap");
    await s.end();
  });
}

test("Share List with no share sheet: one Copied alert, and again once it is closed", async () => {
  setNavigator({ clipboard: { writeText: async () => {} } });
  const row = ioRow("Share List");
  await twice(row);
  assert.equal(up("alert").length, 1, "two quick taps");
  await press("OK");
  row.click();
  await settle();
  assert.equal(up("alert").length, 1, "a later tap");
  await press("OK");
});

test("Copy to Clipboard: one Copied alert, and again once it is closed", async () => {
  let writes = 0;
  setNavigator({ clipboard: { writeText: async () => { writes++; } } });
  const row = ioRow("Copy to Clipboard");
  await twice(row);
  assert.equal(up("alert").length, 1, "two quick taps");
  assert.equal(writes, 1, "one copy");
  await press("OK");
  row.click();
  await settle();
  assert.equal(up("alert").length, 1, "a later tap");
  assert.equal(writes, 2);
  await press("OK");
});

test("Save as File as a download: one file for a double tap", async () => {
  const row = ioRow("Save as File");
  row.click();
  await sleep(150);
  row.click();
  await settle();
  assert.equal(downloads, 1, "two quick taps");
  await sleep(1100);
  row.click();
  await settle();
  assert.equal(downloads, 2, "a later tap");
  await sleep(1100);
});

test("Show QR Code: one sheet, and again once it is closed", async () => {
  const row = ioRow("Show QR Code");
  await twice(row);
  assert.equal(up("sheet").length, 1, "two quick taps");
  await press("Done");
  row.click();
  await settle();
  assert.equal(up("sheet").length, 1, "a later tap");
  await press("Done");
});

test("About: one alert, and again once it is closed", async () => {
  const about = () => home.nav({ tab: "home", path: [] }, { showAlert }).left.onClick();
  about(); about();
  await settle();
  assert.equal(up("alert").length, 1, "two quick taps");
  await press("Close");
  about(); // the bar is drawn again after a visit elsewhere
  await settle();
  assert.equal(up("alert").length, 1, "a later tap");
  await press("Close");
});
