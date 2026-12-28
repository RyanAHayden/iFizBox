// F350: the Details page after Cydia's (screens/details.js): which rows a package's and an app's Details pane has in
// each state, More Information only when it has something to show, the dashed description box, the
// centred footer, and the fake shell's apt.files (Filesystem Content).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packageRows, appRows, moreInfoShown, longText, detailsFooter, detailRows, descGroup, tileCells,
  footerGroup, shownSubtitle } from "./details.js";
import { grouped } from "../nav/ui.js";
import { ROW_ICONS } from "../icons/rowicons.js";
import { withDocument } from "../fakes.test-helper.js";

const labels = (rows) => rows.map((r) => r.label);
const LONG = Array.from({ length: 9 }, (_, i) => `Line ${i + 1} of a long description.`).join("\n");
const SHORT = "A small tweak.";

test("F350: a package that isn't installed: no options, the Version group without Filesystem Content", () => {
  const p = packageRows({ version: "1.2", author: "Jane", maintainer: "Jane", files: true, source: "Havoc",
    section: "Tweaks", worksOn: "iOS 15 – 17", installedSize: "120 KB", depends: ["mobilesubstrate", "preferenceloader"] });
  assert.deepEqual(p.options, []);
  assert.equal(p.versionHeader, "Version");
  assert.deepEqual(labels(p.version), ["Version"]);
  assert.equal(p.version[0].detail, "1.2");
  assert.deepEqual(labels(p.info), ["Source", "Section", "Works On", "Installed Size", "Depends"]);
  assert.equal(p.info.find((r) => r.key === "depends").detail, "mobilesubstrate, preferenceloader");
  assert.equal(p.price, "Free");
  assert.equal(p.payment, false);
  // F402: Conflicts next to Depends, each only with something to list
  const both = packageRows({ depends: ["a"], conflicts: ["b", "c"] }).info;
  assert.deepEqual(labels(both).slice(-2), ["Depends", "Conflicts"]);
  assert.equal(both.at(-1).detail, "b, c");
  assert.deepEqual(labels(packageRows({}).info).filter((l) => l === "Depends" || l === "Conflicts"), []);
});

test("F350: an installed package: Change Package Settings, Installed Package with its version and Filesystem Content", () => {
  const p = packageRows({ installed: "1.1", version: "1.2", author: "Jane", maintainer: "Sam", files: true, source: "Havoc" });
  assert.deepEqual(labels(p.options), ["Change Package Settings", "Maintainer"]);
  assert.equal(p.options[1].detail, "Sam");
  assert.equal(p.versionHeader, "Installed Package");
  assert.deepEqual(labels(p.version), ["Version", "Filesystem Content"]);
  assert.equal(p.version[0].detail, "1.1", "the installed version, not the source's");
  // the site (no packageFiles) and the same maintainer as author
  const site = packageRows({ installed: "1.1", author: "Jane", maintainer: "jane", files: false });
  assert.deepEqual(labels(site.options), ["Change Package Settings"], "Maintainer only when it's someone else");
  assert.deepEqual(labels(site.version), ["Version"], "Filesystem Content is hidden on the site");
});

test("F350: paid, installed-only and sideload tweaks", () => {
  const paid = packageRows({ paid: true });
  assert.equal(paid.price, "Paid");
  assert.equal(paid.payment, true);
  const only = packageRows({ installed: "1.0", installedOnly: true, paid: true });
  assert.equal(only.price, null, "no source sells it");
  assert.equal(only.payment, false);
  assert.ok(!labels(only.info).includes("Source"), "no source to name");
  const tweak = packageRows({ sideloadTweak: true, paid: true });
  assert.equal(tweak.payment, false, "its price is in Works In's Add to an App group");
});

test("F350: More Information only for a long text, a depiction, What's New or Permissions", () => {
  assert.equal(longText(SHORT), false);
  assert.equal(longText(LONG), true);
  assert.equal(longText(""), false);
  assert.equal(moreInfoShown({ text: SHORT }), false, "a short text with no depiction: nothing more to show");
  assert.equal(moreInfoShown({ text: LONG }), true);
  assert.equal(moreInfoShown({ text: SHORT, depiction: true }), true);
  assert.equal(moreInfoShown({ text: "", depiction: false }), false);
  assert.equal(moreInfoShown({ text: SHORT, whatsNew: true }), true, "an app's notes");
  assert.equal(moreInfoShown({ text: SHORT, permissions: 2 }), true, "an app's Permissions");
  assert.equal(moreInfoShown({ text: SHORT, permissions: 0, whatsNew: false }), false);
});

test("F350: an app's rows: Add Tweaks in the sideload build only, Version, Information", () => {
  const lite = appRows({ sideload: true, bundleId: "com.x.app", version: "2.0 (40)", source: "Alt Repo",
    category: "Games", worksOn: "iOS 14 or later", size: "40.0 MB" });
  assert.equal(lite.addTweaks, true);
  assert.deepEqual(labels(lite.version), ["Version"]);
  assert.equal(lite.version[0].detail, "2.0 (40)");
  assert.deepEqual(labels(lite.info), ["Source", "Category", "Works On", "Size", "Bundle ID"]);
  const jb = appRows({ sideload: false, bundleId: "com.x.app", version: "1.0", tooBig: true, size: "3.0 GB",
    storeVersion: "1.1", storeRequires: "iOS 16 or later" });
  assert.equal(jb.addTweaks, false);
  assert.deepEqual(labels(jb.info), ["Source", "Category", "Works On", "Size", "App Store Requires", "Bundle ID"]);
  assert.deepEqual(labels(jb.version), ["Version", "App Store"], "F512: the App Store's version sits under Version");
  assert.equal(jb.version[0].cls, undefined);
  assert.equal(appRows({ version: "0.31", storeVersion: "3.2", older: true }).version[0].cls, "size-over");
  assert.equal(jb.info.find((r) => r.key === "size").cls, "size-over", "red past the website's cap");
  assert.equal(jb.info[1].detail, "App", "no category: App");
});

test("F350: every row names a tile the map has", () => {
  const all = [packageRows({ installed: "1", author: "a", maintainer: "b", files: true, section: "S", installedSize: "1 KB", depends: ["d"] }),
    appRows({ sideload: true, bundleId: "x", size: "1 MB", storeVersion: "1", storeRequires: "iOS 1" })];
  for (const p of all) for (const r of [...(p.options ?? []), ...p.version, ...p.info]) assert.ok(ROW_ICONS[r.icon], `${r.label}: ${r.icon}`);
  for (const name of ["pkgMore", "pkgBlock", "pkgTweaks", "pkgWish", "pkgLink"]) assert.ok(ROW_ICONS[name], name);
});

test("F350: Cydia's footer: the id, then · source - section", () => {
  assert.equal(detailsFooter("com.x.tweak", "Havoc", "Tweaks"), "com.x.tweak\n· Havoc - Tweaks");
  assert.equal(detailsFooter("com.x.tweak", "", "Tweaks"), "com.x.tweak\n· Tweaks");
  assert.equal(detailsFooter("com.x.tweak", "", null), "com.x.tweak");
});

test("F350: the DOM: tiles on every row, the Version row a link, the dashed box, the centred footer", () => withDocument(() => {
  const p = packageRows({ installed: "1.1" });
  const g = grouped([{ header: p.versionHeader, rows: detailRows(p.version, { version: { href: "#/x" } }) }]).firstElementChild;
  assert.equal(g.querySelectorAll(".row-icon").length, 1);
  const version = g.querySelector(".cell-inner");
  assert.equal(version.href, "#/x", "F392: the Version row opens the Version page");
  assert.ok(version.classList.contains("chevron"));
  assert.equal(version.querySelector(".cell-detail").textContent, "1.1");
  const d = descGroup("See https://x.dev/a.");
  assert.ok(d.querySelector(".cy-desc"));
  assert.ok(d.querySelector(".cy-desc-text"));
  assert.equal(d.querySelector("a").href, "https://x.dev/a", "links stay links");
  assert.ok(descGroup("x", { full: true }).querySelector(".cy-desc-full"));
  const t = tileCells(grouped([{ rows: [{ label: "Block" }, { label: "Block Jane" }] }]).firstElementChild, "pkgBlock");
  assert.equal(t.querySelectorAll(".row-icon").length, 2);
  tileCells(t, "pkgBlock");
  assert.equal(t.querySelectorAll(".row-icon").length, 2, "once");
  const f = footerGroup("id\n· S").firstElementChild;
  assert.ok(f.querySelector(".group-footer").classList.contains("cy-foot"));
}));

test("F350: the footer is centred in every era, the box clamps to 6 lines", () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(read("packages.css"), /\.group-footer\.cy-foot \{ text-align: center; \}/);
  for (const era of ["ios7", "ios13"]) {
    assert.match(read(`${era}.css`), new RegExp(`html\\[data-style="${era}"\\] \\.group-footer\\.cy-foot \\{ text-align: center; \\}`), era);
  }
  assert.match(read("packages.css"), /-webkit-line-clamp: 6/);
});

test("F350: the gallery is headed Preview and the old tiles row is gone from both pages", () => {
  const altstore = readFileSync(new URL("./altstore.js", import.meta.url), "utf8");
  const browse = readFileSync(new URL("./browse.js", import.meta.url), "utf8");
  assert.doesNotMatch(altstore, /"Screenshots"/);
  for (const [name, src] of [["altstore.js", altstore], ["browse.js", browse]]) assert.doesNotMatch(src, /\btileRow\(/, name);
});

test("F350: the fake shell's apt.files reads info/<id>[:arch].list, as Apt.swift does", async () => {
  const { createFakeNative, makeFixture } = await import("../../../native/fake/fake-native.mjs");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const fx = makeFixture();
  try {
    const info = join(fx.prefix, "var/lib/dpkg/info");
    mkdirSync(info, { recursive: true });
    writeFileSync(join(info, "a.list"), "/.\n/var/jb\n/var/jb/Library/a.dylib\n");
    writeFileSync(join(info, "b:iphoneos-arm64.list"), "/.\n/var/jb/usr/bin/b\n");
    const native = createFakeNative({ prefix: fx.prefix, remote: fx.remote });
    assert.deepEqual(await native.call("apt.files", { id: "a" }), ["/var/jb", "/var/jb/Library/a.dylib"]);
    assert.deepEqual(await native.call("apt.files", { id: "b" }), ["/var/jb/usr/bin/b"]);
    assert.equal(await native.call("apt.files", { id: "c" }), null);
    await assert.rejects(native.call("apt.files", { id: "../x" }));
  } finally { fx.cleanup(); }
});

test("B361: an IPA's rows: an app's without Source, Category or the Version page; its file's facts in Information", async () => {
  const { ipaRows } = await import("./details.js");
  const lite = ipaRows({ sideload: true, bundleId: "com.x.delta", version: "1.5", minimumOS: "14.0", size: "10.0 MB", extensions: 2, file: "Delta 1.5.ipa" });
  assert.equal(lite.addTweaks, true);
  assert.deepEqual(labels(lite.version), ["Version"]);
  assert.equal(lite.version[0].detail, "1.5");
  assert.deepEqual(labels(lite.info), ["Works On", "Size", "Extensions", "Bundle ID", "File"]);
  assert.equal(lite.info[0].detail, "iOS 14.0 or later");
  assert.equal(lite.info.at(-1).detail, "Delta 1.5.ipa");
  for (const r of [...lite.version, ...lite.info]) assert.ok(ROW_ICONS[r.icon], `${r.label}: a tile`);
  const bare = ipaRows({ file: "x.ipa" });
  assert.equal(bare.addTweaks, false, "no bundle ID (or not the sideload build): no Add Tweaks");
  assert.deepEqual(labels(bare.info), ["Size", "Bundle ID", "File"]);
  assert.equal(bare.version[0].detail, "—");
});

// F453: the "N installs" line shows only past the minimum count, and not at all without counts.
import { installsLine } from "./details.js";
test("F453 installsLine: only past the minimum", () => {
  assert.equal(installsLine(undefined), null);
  assert.equal(installsLine(0), null);
  assert.equal(installsLine(5), null);
  assert.equal(installsLine(6), "6 installs");
  assert.equal(installsLine(1234), "1,234 installs");
});

// F616: an app's subtitle heads the description box, whole, unless the description already starts with it.
test("F616: the subtitle above the description, left out when the description starts with it", () => {
  assert.equal(shownSubtitle("Know when.", ""), "Know when.");
  assert.equal(shownSubtitle("", "Text"), "");
  assert.equal(shownSubtitle(undefined, "Text"), "");
  assert.equal(shownSubtitle("Know when.", "A countdown app."), "Know when.");
  assert.equal(shownSubtitle("Know when you’re going.", "know when  you're going, and more"), "");
  assert.equal(shownSubtitle("A countdown…", "A countdown\nfor everything."), "");
  assert.equal(shownSubtitle("Video", "Videos for everyone."), "Video", "only whole words count");
});

test("F616: descGroup: the subtitle whole in its own line, a box with it alone", () => withDocument(() => {
  const both = descGroup("A countdown app.", { subtitle: "Know when." });
  assert.equal(both.querySelector(".cy-desc-sub").textContent, "Know when.");
  assert.equal(both.querySelector(".cy-desc-text").textContent, "A countdown app.");
  assert.equal(both.querySelector(".cy-desc").firstElementChild, both.querySelector(".cy-desc-sub"));
  const alone = descGroup("", { subtitle: "Know when." });
  assert.equal(alone.querySelector(".cy-desc-sub").textContent, "Know when.");
  assert.equal(alone.querySelector(".cy-desc-text"), null);
  assert.equal(descGroup("Know when. More.", { subtitle: "Know when" }).querySelector(".cy-desc-sub"), null);
}));

test("F616: More Information has the box for an app with only a subtitle, and both texts", async () => {
  const { appInfoNodes } = await import("./altstore.js");
  await withDocument(async () => {
    const app = { bundleIdentifier: "com.x.app", versions: [{}], subtitle: "Know when.", localizedDescription: "" };
    const [slot] = appInfoNodes(app, { lookup: async () => null });
    assert.equal(slot.querySelector(".cy-desc-sub").textContent, "Know when.");
    const [late] = appInfoNodes(app, { lookup: async () => ({ description: "From the App Store." }) });
    await new Promise((res) => setTimeout(res, 0));
    assert.equal(late.querySelector(".cy-desc-sub").textContent, "Know when.");
    assert.equal(late.querySelector(".cy-desc-text").textContent, "From the App Store.");
    const [group] = appInfoNodes({ ...app, localizedDescription: "A countdown app." });
    assert.equal(group.querySelector(".cy-desc-sub").textContent, "Know when.");
    assert.equal(appInfoNodes({ versions: [{}], subtitle: "Know when.", localizedDescription: "" }).length, 1);
    assert.equal(appInfoNodes({ versions: [{}], localizedDescription: "" }).length, 0);
  });
});
