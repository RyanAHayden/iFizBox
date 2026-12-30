// F327: screens/moresources.js: its routes (#/sources/more and the old #/sources/manage/recommended are Find Sources,
// findsources.test.js), the Sources tab's Find Sources row and its groups named by content, Home's row, and
// core/recommended.js's dev / modded tags.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeDocument, memStorage, fakeIndexedDB } from "../fakes.test-helper.js";

globalThis.localStorage = memStorage({ "ifizbox.device": "iphoneos-arm64" }); // Settings > Device: rootless
globalThis.document = fakeDocument();
globalThis.CSS ??= { escape: (s) => String(s) };
globalThis.requestAnimationFrame ??= (f) => setTimeout(f, 0);
globalThis.indexedDB = fakeIndexedDB(); // the website's backend (backend-http.js) keeps its sources there
globalThis.fetch = async () => { throw new Error("offline"); };
delete globalThis.ifizboxNative;
const sources = await import("./sources.js");
const more = await import("./moresources.js");
const { format } = await import("../router.js");
const { rowIcon } = await import("../icons/rowicons.js");
const { RECOMMENDED_SOURCES, recommendedGroups, shortWhy, recGroupOf } = await import("../core/recommended.js");
const { sourceWarning } = await import("../core/warnings.js");

const ctx = () => ({ go() {}, setBadge() {}, setTitle() {}, showHUD: () => () => {} });

test("#/sources/more, its find and all routes and the old Recommended and App Sources routes are Find Sources", () => {
  const route = { tab: "sources", path: ["more"] };
  assert.equal(format(route), "#/sources/more");
  assert.equal(more.moreHref(), "#/sources/more");
  for (const path of [["more"], ["more", "find", "x"], ["more", "apps"], ["manage", "recommended"]]) {
    assert.equal(more.page({ tab: "sources", path }), "root", path.join("/"));
    assert.equal(sources.nav({ tab: "sources", path }, ctx()).title, "Find Sources");
  }
  assert.equal(more.page({ tab: "sources", path: ["more", "all", "apps", "updated"] }), "root");
  for (const path of [["more", "nope"], ["more", "apps", "x"]]) assert.equal(more.page({ tab: "sources", path }), "missing", path.join("/"));
  assert.equal(more.isMore({ tab: "sources", path: ["manage", "recommended", "alt:https://x.test/"] }), false);
});

test("F327: the Sources tab: Find Sources under All Sources (plus tile, no badge), no Recommended or Find More rows", () => {
  const row = more.moreRow();
  assert.equal(row.label, "Find Sources");
  assert.equal(row.subtitle, "More places to get apps and tweaks");
  assert.equal(row.href, "#/sources/more");
  assert.deepEqual(row.icon, rowIcon("moreSources"));
  // The root list in the fake DOM needs the pull-to-refresh markup (screens/rootcopies.test.js builds that); the
  // wiring is read here, the drawn tab is in the journal's 3x renders.
  const src = readFileSync(new URL("./sources.js", import.meta.url), "utf8");
  assert.match(src, /href: format\(\{ tab: "sources", path: \["\*"\] \}\),\n  \}, moreSourcesRow\(\)\];/);
  assert.match(src, /moreBadge\(cells\[1\]\)/, "the badge is asked for (notAddedCount says 0)");
  assert.doesNotMatch(src, /findMoreRow|recommendedRow|Individual Sources/);
});

test("F327: the Sources list's groups are named by what they hold", () => {
  const apt = (k) => ({ key: `deb:https://${k}.test/:./` });
  const alt = (k) => ({ key: `alt:https://${k}.test/a.json` });
  const shown = [apt("a"), alt("b"), apt("c")];
  const g = sources.sourceGroups({ shown, list: shown });
  assert.deepEqual(g.map((x) => [x.header, x.list.length]), [["Tweak Sources", 2], ["App Sources", 1]]);
  assert.deepEqual(sources.sourceGroups({ shown: [alt("b")], list: [alt("b")] }).map((x) => x.header), ["App Sources"]);
  // the sideload app: App Sources, then its Tweak Sources (F302)
  const lite = sources.sourceGroups({ shown: [alt("b")], list: [alt("b")], tweakShown: [apt("a")], tweakList: [apt("a")], sideload: true });
  assert.deepEqual(lite.map((x) => [x.header, x.tweak]), [["App Sources", false], ["Tweak Sources", true]]);
  // searching: each header counts
  const s = sources.sourceGroups({ shown, list: [shown[0]], searching: true });
  assert.deepEqual(s.map((x) => x.header), ["Tweak Sources: 1 of 2", "App Sources: 0 of 1"]);
  assert.ok(!readFileSync(new URL("./sources.js", import.meta.url), "utf8").includes("AltStore Sources"));
});

test("F327/B295: Home opens Find Sources from its tile, not a list row, at #/sources/more", async () => {
  const { homeLinks, MORE_SOURCES_TILE } = await import("./home.js");
  assert.equal(MORE_SOURCES_TILE.label, "Find Sources");
  assert.equal(MORE_SOURCES_TILE.href, "#/sources/more");
  const rows = homeLinks().flatMap((g) => g.rows);
  assert.ok(!rows.some((r) => r.label === "More Sources" || r.label === "Recommended Sources"));
});

test("F327: every recommended app source is tagged dev or modded; no source on the piracy list", () => {
  for (const r of RECOMMENDED_SOURCES) {
    if (r.jailbreak) assert.equal(r.tag, undefined, r.name);
    else assert.ok(r.tag === "dev" || r.tag === "modded", `${r.name}: ${r.tag}`);
    assert.equal(sourceWarning(r.url), null, `${r.name} is not a piracy source`);
  }
  assert.deepEqual(RECOMMENDED_SOURCES.filter((r) => r.tag === "modded").map((r) => r.name), ["RyukGram"]);
  const rows = RECOMMENDED_SOURCES.map((rec) => ({ rec }));
  assert.deepEqual(recommendedGroups(rows).map((g) => g.id), ["tweaks", "dev", "modded"]);
  assert.equal(recGroupOf({ jailbreak: true, tag: "modded" }), "tweaks");
  assert.equal(shortWhy({ name: "Havoc", why: "Havoc: over 500 tweaks." }), "Over 500 tweaks.");
  assert.equal(shortWhy({ name: "X", why: "Over 20 apps." }), "Over 20 apps.");
});

test("Find Sources has no badge, though recommended sources aren't added", async () => {
  const { recRows } = await import("./manage.js");
  assert.ok((await recRows()).some((r) => !r.added));
  assert.equal(await more.notAddedCount(), 0);
});
