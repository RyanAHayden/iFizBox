// B671: a shared /app?id=…&source=… link opened in Firefox on iPhone: Firefox reloads a tab that sat in the background
// (while the person added the source, or came back from the "Open in iFizBox?" prompt), and the page's in-memory shared
// source was gone: Install in iFizBox then sent ifizbox://package?id=… (a source the app doesn't have), and iFizBox opened
// on nothing. The shared source is now kept in the browser's storage, with the app's id it was shared for.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { memStorage } from "./fakes.test-helper.js";

const SRC = "https://a.example/apps.json";
const appLink = (id) => `ifizbox://app?id=${id}&source=${encodeURIComponent(SRC)}`;

// A fresh copy of the module: the page loaded again (its variables start empty).
let n = 0;
const reloaded = () => import(`./websign-gate.js?reload=${++n}`);

function installLinkOf(gate, id, storage) {
  const opened = [];
  gate.siteGateRows({ id, install: () => {}, open: (u) => opened.push(u), storage })[0].onClick();
  return opened[0];
}

test("a reloaded page still sends the shared source with Install in iFizBox", async () => {
  const storage = memStorage();
  const first = await reloaded();
  first.setSharedAppSource(SRC, "com.a.b", storage); // app.js, on the /app link
  assert.equal(installLinkOf(first, "com.a.b", storage), appLink("com.a.b"));
  const again = await reloaded(); // Firefox reloaded the tab
  assert.equal(installLinkOf(again, "com.a.b", storage), appLink("com.a.b"));
});

test("the shared source is for the app it was shared for, not another app's page", async () => {
  const storage = memStorage();
  const gate = await reloaded();
  gate.setSharedAppSource(SRC, "com.a.b", storage);
  assert.equal(installLinkOf(await reloaded(), "com.other.app", storage), "ifizbox://package?id=com.other.app");
});

test("a new /app link without a source forgets the old one", async () => {
  const storage = memStorage();
  const gate = await reloaded();
  gate.setSharedAppSource(SRC, "com.a.b", storage);
  gate.setSharedAppSource(null, "com.a.b", storage);
  assert.equal(installLinkOf(await reloaded(), "com.a.b", storage), "ifizbox://package?id=com.a.b");
});
