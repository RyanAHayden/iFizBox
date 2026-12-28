// B763: the App Store's ratings can come after Popular and Top 25 drew their first order (3 s): both are ordered
// again then, without being reopened. SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, fakeIndexedDB, memStorage } from "./fakes.test-helper.js";

globalThis.indexedDB = fakeIndexedDB();
globalThis.localStorage = memStorage();
globalThis.document = fakeDocument();
globalThis.location = { hash: "#/home/browse" };
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
globalThis.cancelAnimationFrame = clearTimeout;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
const create = globalThis.document.createElement;
globalThis.document.createElement = (tag) => Object.assign(create.call(document, tag),
  { clientHeight: 800, scrollTop: 0, offsetTop: 0, getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, right: 320, width: 320, height: 100 }) });
globalThis.innerWidth = 320;

// The App Store answers after the first order is drawn. "Zulu", last by name and date, is the only well rated app.
let answered = false;
globalThis.fetch = async (url) => {
  const asked = new URL(url, "https://site.test").searchParams.get("bundleIds");
  if (!asked) return { ok: false, status: 404, text: async () => "" };
  await new Promise((r) => setTimeout(r, 3600));
  answered = true;
  const results = asked.split(",").map((bundleId) => ({ bundleId, version: "1.0",
    trackName: bundleId === "com.pop.zulu" ? "Zulu" : "Other", averageUserRating: bundleId === "com.pop.zulu" ? 5 : 0, userRatingCount: 9000 }));
  return { ok: true, text: async () => JSON.stringify({ results }) };
};

const { catalog } = await import("./catalog.js");
const { getParser } = await import("./backend.js");
const browse = await import("./screens/browse.js");
catalog.ensure = async () => {};

const app = (name) => ({ name, bundleIdentifier: `com.pop.${name.toLowerCase()}`,
  versions: [{ version: "1.0", date: "2026-01-01", downloadURL: `https://a.test/${name}.ipa` }] });
await getParser().catalog("loadAlt", ["alt:https://pop.test", JSON.stringify({ name: "Pop", apps: ["Alpha", "Bravo", "Zulu"].map(app) })]);

// The names in the order the rows stand on screen.
const order = (root) => root.querySelectorAll(".pkg-vlist").at(-1).querySelectorAll(".pkg-row")
  .map((r) => [Number(/translateY\((-?[\d.]+)px\)/.exec(r.style.transform ?? "")?.[1] ?? 0), r.querySelector(".pkg-name").textContent])
  .sort((a, b) => a[0] - b[0]).map(([, name]) => name);
const until = async (ok, ms) => { for (const end = Date.now() + ms; !ok() && Date.now() < end;) await new Promise((r) => setTimeout(r, 20)); };

const attach = () => {
  const body = Object.assign(fakePage(), { clientHeight: 800, scrollTop: 0 });
  return body;
};

test("Popular and Top 25 are ordered again when the App Store answers after the first order", async () => {
  const popular = attach(), top = attach();
  // as screens/home.js opens Popular
  const listed = browse.renderSearchableList(popular, { tab: "home", path: ["browse", "popular"] }, () => catalog.partial.popular(),
    { order: "Popular", wide: { rows: () => catalog.partial.popular({ limit: Number.MAX_SAFE_INTEGER }), limit: 50 } });
  browse.renderBrowseHome(top, { tab: "home", path: ["browse"] }, {});
  browse.setBrowseFilter("top");
  await listed;
  await until(() => [popular, top].every((b) => b.querySelector(".pkg-row")), 5000);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(answered, false, "the first order is drawn before the App Store answers");
  assert.equal(order(popular)[0], "Alpha");
  assert.equal(order(top)[0], "Alpha");

  await until(() => answered && [popular, top].every((b) => order(b)[0] === "Zulu"), 6000);
  assert.deepEqual(order(popular), ["Zulu", "Alpha", "Bravo"], "Popular");
  assert.deepEqual(order(top), ["Zulu", "Alpha", "Bravo"], "Top 25");
});
