// B686: a list row whose own icon link is dead asks for the next source's picture at once, not at the next scroll.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "../fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.document = fakeDocument();
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => {
  const n = create(tag);
  n.clientHeight = 800;
  n.scrollTop = 0;
  n.offsetTop = 0;
  return n;
};
globalThis.innerWidth = 320;
globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => "" });

const browse = await import("./browse.js");
const { appIndex } = await import("./appindex-feed.js");
const { catalog } = await import("../catalog.js");

const idle = () => new Promise((r) => setTimeout(r, 200)); // past the list's 120 ms "scrolling stopped"
const app = (bundle, icon) => ({ id: bundle, bundle, name: "Carrot++", key: "alt:a", version: "1.0", short: "", kind: "ipa", icon });
// The same app in other sources, as the index holds them.
const others = (bundle, ...icons) => appIndex().addEntries(icons.map((iconURL, i) =>
  ({ bundle, id: bundle, key: `alt:${i}`, stanza: { name: "Carrot++", ipa: { iconURL } } })));

async function oneRow(item) {
  const page = Object.assign(fakePage(), { clientHeight: 800, scrollTop: 0 });
  const list = browse.packageList(page, { tab: "search", path: [] }, [item], { letters: false });
  await idle();
  return { list, row: list.el.querySelectorAll(".pkg-row")[0] };
}
// What the <img> asks for, then its load failing (the fake <img> has no decode(): onerror/onload).
const asked = (row) => row._.img.dataset.url ?? null;
const fail = (row) => row._.img.onerror();

test("a dead own icon: the other source's picture at once, with no scroll; none left, it stops", async () => {
  others("com.carrot", "https://b.test/dead.png", "https://c.test/good.png");
  const { row } = await oneRow(app("com.carrot", "https://a.test/dead.png"));
  assert.equal(asked(row), "https://a.test/dead.png");
  fail(row);
  assert.equal(asked(row), "https://b.test/dead.png");
  fail(row);
  assert.equal(asked(row), "https://c.test/good.png");
  row._.img.onload();
  assert.equal(row._.art.classList.contains("own"), true);
});

test("every picture dead: each is asked for once and the section icon stays", async () => {
  others("com.gone", "https://b.test/gone.png");
  const { row } = await oneRow(app("com.gone", "https://a.test/gone.png"));
  fail(row);
  fail(row);
  assert.equal(asked(row), null);
  assert.equal(row._.art.classList.contains("own"), false);
});

test("slow failures, the index's memory of the first one gone: it is still not asked for again", async () => {
  others("com.slow", "https://b.test/slow.png");
  const { row } = await oneRow(app("com.slow", "https://a.test/slow.png"));
  fail(row);
  appIndex().clearFailed(); // as after ICON_RETRY_MS, or the network coming back
  fail(row);
  assert.equal(asked(row), null);
});

test("the index has not heard of the other source yet: the row asks the sources, then shows its picture", async () => {
  const stanza = (iconURL) => ({ name: "Carrot++", ipa: { iconURL } });
  const real = catalog.package;
  catalog.package = async (id, key) => (key === "*"
    ? { key: "alt:a", stanza: stanza("https://a.test/unfed.png"), others: [{ key: "alt:b" }] }
    : { key, stanza: stanza("https://b.test/unfed.png"), others: [] });
  try {
    const { row } = await oneRow(app("com.unfed", "https://a.test/unfed.png"));
    fail(row);
    await idle();
    assert.equal(asked(row), "https://b.test/unfed.png");
  } finally { catalog.package = real; }
});

test("a row recycled meanwhile is left to its new item", async () => {
  others("com.old", "https://b.test/old.png");
  const { list, row } = await oneRow(app("com.old", "https://a.test/old.png"));
  const stale = row._.img.onerror;
  row._item = app("com.new", "https://a.test/old.png"); // the same dead URL under another row
  stale();
  assert.equal(asked(row), null);
  list.destroy?.();
});
