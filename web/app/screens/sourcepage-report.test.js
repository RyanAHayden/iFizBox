// F656: an added source Find Sources lists keeps its report warning and Report This Source (made-up sources).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage, tick } from "../fakes.test-helper.js";

const uri = (n) => `https://${n}.test/apps.json`;
const key = (n) => `alt:${uri(n)}`;
const listed = (n, flag) => ({ url: uri(n), name: n, icon: "", first: "2026-01-02", count: 1, ...(flag ? { flag } : {}),
  apps: [{ n: `App ${n}`, b: `test.${n}`, d: "does things", i: "" }] });
const LIST = [listed("bad", "malware"), listed("broke", "broken"), listed("fine"), listed("unadded", "malware")];
const ADDED = ["bad", "broke", "fine", "other"];
const posted = [];

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage({ "ifizbox.device": "none" });
globalThis.document = fakeDocument();
globalThis.location ??= { hash: "" };
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.innerWidth = 320;
globalThis.fetch = async (url, init) => {
  if (init?.method === "POST") {
    posted.push([String(url), JSON.parse(init.body)]);
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  }
  if (!String(url).endsWith("/api/directory.json")) throw new Error("offline");
  return { ok: true, json: async () => LIST };
};
delete globalThis.ifizboxNative;

const { getBackend } = await import("../backend.js");
const backend = getBackend();
backend.sources = async () => ADDED.map((n) => ({ key: key(n), kind: "altstore", uri: uri(n), name: n, updated: Date.now(), error: null }));
backend.text = async (u) => {
  const n = new URL(u).hostname.split(".")[0];
  return JSON.stringify({ name: n, identifier: `test.${n}`, apps: [{ name: `App ${n}`, bundleIdentifier: `test.app.${n}`,
    versions: [{ version: "1.0", date: new Date().toISOString(), downloadURL: `https://${n}.test/${n}.ipa`, size: 1 }] }] });
};

const { catalog } = await import("../catalog.js");
const { renderAltSource } = await import("./altstore.js");
const manage = await import("./manage.js");

const wait = () => new Promise((r) => setTimeout(r, 300));
const labels = (el) => el.querySelectorAll(".cell-label").map((n) => n.textContent);
const reports = (el) => labels(el).filter((l) => l === "Report This Source").length;
async function draw(n) {
  const body = fakePage();
  await renderAltSource(body, { tab: "sources", path: [key(n)] }, key(n));
  await wait();
  return body;
}
catalog.ensure();
await wait();

test("an added source reported as malware shows the warning, the row and the footer", async () => {
  const body = await draw("bad");
  assert.match(body.textContent, /App bad/);
  assert.equal(reports(body), 1);
  assert.match(body.textContent, /Reported as Malware/);
  assert.match(body.textContent, /Reports add a warning\. They never hide or block a source\./);
});

test("Reported Not Working for a broken one; no warning for an unflagged one", async () => {
  assert.match((await draw("broke")).textContent, /Reported Not Working/);
  const fine = await draw("fine");
  assert.equal(reports(fine), 1);
  assert.ok(!labels(fine).includes("Warning"));
});

test("an added source Find Sources doesn't list, and a source not added, get neither", async () => {
  for (const n of ["other", "unadded"]) {
    const body = await draw(n);
    assert.equal(reports(body), 0, n);
    assert.ok(!labels(body).includes("Warning"), n);
  }
});

test("the page before adding has one of each, for an added source too", async () => {
  for (const n of ["unadded", "bad"]) {
    const body = fakePage();
    await manage.render(body, { tab: "sources", path: ["manage", "recommended", key(n)] },
      { go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {} });
    await wait();
    assert.equal(reports(body), 1, n);
    assert.equal(labels(body).filter((l) => l === "Warning").length, 1, n);
  }
});

test("the row asks what's wrong and sends it", async () => {
  const body = await draw("fine");
  body.querySelectorAll(".cell-inner").find((n) => n.textContent === "Report This Source").click();
  let box;
  for (let i = 0; i < 60 && !box; i++) { await tick(); box = document.body.querySelectorAll(".alert").at(-1); }
  assert.match(box.textContent, /What's wrong with fine\?/);
  box.querySelectorAll("button").find((b) => b.textContent === "Malware").click();
  await wait();
  assert.deepEqual(posted.at(-1), ["/api/directory/report", { url: uri("fine"), reason: "malware" }]);
});
