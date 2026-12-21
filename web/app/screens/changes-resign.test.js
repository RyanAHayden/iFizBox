// B684: a Needs Re-sign row of an app installed under a suffixed bundle ID opens the app's page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decorate, resignHref, isResignPage, resignFind, resignNow } from "./changes.js";
import { packageShareItems } from "./browse.js";
import { appOf, pageKind } from "./installed.js";
import { parse, format } from "../router.js";

const ID = "app.ish.iSH.ABCDE12345";
const route = { tab: "changes", path: [] };

test("a Needs Re-sign row links to the app's page, not a package page under its suffixed ID", () => {
  const row = { _: { a: { href: "#/changes/package%3A" + ID } }, dataset: {} };
  decorate(row, { id: ID, change: "resign", sig: "expired" }, route);
  const to = parse(row._.a.href);
  assert.deepEqual([to.tab, ...to.path], ["changes", `app:${ID}`]);
  assert.deepEqual(appOf(to.path.at(-1)), { id: ID, key: null });
  assert.equal(isResignPage(to), true);
  assert.equal(pageKind(to, "sideload"), "app");
  assert.equal(row._.a.href, resignHref({ id: ID }, route));
});

test("other rows keep their package link, and package pages aren't taken for app pages", () => {
  const row = { _: { a: { href: "#/changes/package%3Abash" } }, dataset: {} };
  decorate(row, { id: "bash", change: "updated" }, route);
  assert.equal(row._.a.href, "#/changes/package%3Abash");
  assert.equal(isResignPage({ tab: "changes", path: ["package:bash"] }), false);
});

test("Share on a Needs Re-sign row links to the app's own bundle ID, not the suffixed one", async () => {
  const native = { call: async (m) => (m === "signing.installed"
    ? { apps: [{ bundleId: ID, originalBundleId: "app.ish.iSH", name: "iSH", version: "1.3.2", expires: "2026-12-01T00:00:00Z" }] } : null) };
  const [row] = await resignNow({ available: [] }, { mode: "sideload", native, get: () => 2, now: new Date("2026-12-21T00:00:00Z") });
  assert.equal(row.id, ID); // the row still stands for the installed app
  const [copy] = packageShareItems(row, null, { origin: "https://x.test", mode: "sideload" });
  assert.equal(copy.text, "https://x.test/" + format({ tab: "search", path: ["package:app.ish.iSH"] }));
});

test("the app's source entry is found under its original bundle ID", async () => {
  const listed = { key: "k", stanza: { version: "1.3.2" } };
  const record = { name: "iSH", signed: { bundleId: ID, originalBundleId: "app.ish.iSH" } };
  const asked = [];
  const find = async (id) => { asked.push(id); return id === "app.ish.iSH" ? listed : null; };
  assert.equal(await resignFind(ID, "k", undefined, record, find), listed);
  assert.deepEqual(asked, [ID, "app.ish.iSH"]);
  assert.equal(await resignFind("x", null, undefined, { signed: null }, find), null);
});
