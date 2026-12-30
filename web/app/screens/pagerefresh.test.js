// N11: after a run changes what's installed (catalog.onChange), an APT package page still on screen updates its nav
// bar button (Install <-> Modify) and the history Modify's sheet reads, without being opened again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshPackagePages } from "./browse.js";
import { appStanza, parseAltSource } from "../core/altparse.js";

const apt = (id, connected = true) => ({ body: { isConnected: connected }, id, key: "k", pkg: { stanza: { kind: "deb", package: id } },
  history: { name: id, versions: [{ version: "1", installed: false, keys: ["k"] }] } });
const hist = (installed) => ({ name: "x", versions: [{ version: "2", installed, keys: ["k"] }] });

test("installed now: the page's button becomes Modify and its history is the new one", async () => {
  const page = apt("tree");
  const pages = new Map([["#/search/package:tree", page]]);
  const labels = [];
  const asked = [];
  await refreshPackagePages(pages, { history: async (id, key) => { asked.push([id, key]); return hist(true); },
    label: (body, l) => labels.push([body, l]) });
  assert.deepEqual(asked, [["tree", "k"]]);
  assert.deepEqual(labels, [[page.body, "Modify"]]);
  assert.equal(page.history.versions[0].installed, true);
});

test("removed now: back to Install", async () => {
  const pages = new Map([["a", apt("tree")]]);
  const labels = [];
  await refreshPackagePages(pages, { history: async () => hist(false), label: (_, l) => labels.push(l) });
  assert.deepEqual(labels, ["Install"]);
});

test("pages no longer on screen are dropped; AltStore pages and failed lookups are left alone", async () => {
  const gone = apt("gone", false);
  const ipa = { ...apt("app"), pkg: { stanza: { kind: "ipa", ipa: {} } } };
  const broken = apt("broken");
  const before = broken.history;
  const pages = new Map([["g", gone], ["i", ipa], ["b", broken]]);
  const labels = [];
  await refreshPackagePages(pages, { history: async (id) => { if (id === "broken") throw new Error("worker"); return assert.fail(id); },
    label: (_, l) => labels.push(l) });
  assert.deepEqual([...pages.keys()], ["i", "b"]);
  assert.deepEqual(labels, []);
  assert.equal(broken.history, before);
});

// B561: a page opened before a refresh landed drew the old row; when the catalog changes to a new version it is drawn again.
test("a newer version in the catalog redraws the page; the same version does not", async () => {
  const page = apt("tree");
  page.pkg.stanza.version = "1";
  const pages = new Map([["a", page]]);
  const drawn = [];
  const opts = { history: async () => hist(false), label: () => {}, redraw: (p, found) => drawn.push(found) };
  await refreshPackagePages(pages, { ...opts, fresh: async () => ({ stanza: { kind: "deb", package: "tree", version: "1" } }) });
  assert.deepEqual(drawn, []);
  const newer = { stanza: { kind: "deb", package: "tree", version: "2" } };
  await refreshPackagePages(pages, { ...opts, fresh: async () => newer });
  assert.deepEqual(drawn, [newer]);
});

// B836: the row as a parsed AltStore source gives it: no ipa.version, the newest is stanza.version.
const appRow = (...versions) => ({ stanza: appStanza(parseAltSource({ name: "s", apps: [{ name: "App", bundleIdentifier: "com.example.app",
  versions: versions.map((version) => ({ version, date: "2026-01-01", downloadURL: `https://example.com/${version}.ipa` })) }] }).apps[0],
{ url: "https://example.com/s.json", name: "s" }) });

test("an app's page redraws on a newer version too; the same version does not", async () => {
  const page = { ...apt("app"), pkg: appRow("1.0") };
  const pages = new Map([["i", page]]);
  const drawn = [];
  const opts = { history: async () => assert.fail("apps keep their state"), label: () => {}, redraw: (p, found) => drawn.push(found) };
  await refreshPackagePages(pages, { ...opts, fresh: async () => appRow("1.0") });
  assert.deepEqual(drawn, []);
  const newer = appRow("1.1", "1.0");
  await refreshPackagePages(pages, { ...opts, fresh: async () => newer });
  assert.deepEqual(drawn, [newer]);
});
