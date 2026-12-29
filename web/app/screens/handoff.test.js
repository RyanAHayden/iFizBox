// F76: what the Share sheet lists on a source's page and on an app's page (screens/handoff.js shareItems).
import { test } from "node:test";
import assert from "node:assert/strict";
import { shareItems, sourceUrlOf, APP_TILES, SIDELOAD_TOOLS, headerShareButton, ownIconFile } from "./handoff.js";
import { NAME } from "../brand.js";
import { fakeDocument } from "../fakes.test-helper.js";

const ORIGIN = "https://ifizbox.com";
const APT = { key: "deb:https://repo.example/:./", uri: "https://repo.example/", dist: "./" };
const ALT = { key: "alt:https://alt.example/apps.json", kind: "altstore", uri: "https://alt.example/apps.json" };
const kinds = (items) => items.filter((i) => i.kind !== "link").map((i) => (i.kind === "open" ? i.label : i.kind));

const THREE = [`Share ${NAME} link`, "Copy Source Link", "Add on Another Device"];
const labels = (items) => items.map((i) => i.label);

test("B767a: a source's share is three entries, AltStore or APT, in every build", () => {
  for (const source of [ALT, APT, { ...ALT, format: "esign" }, { ...ALT, format: "scarlet" }, { ...ALT, format: "gbox" }]) {
    for (const jailbroken of [true, false]) {
      for (const mode of ["site", "sideload", "jailbreak"]) {
        assert.deepEqual(labels(shareItems(source, { origin: ORIGIN, jailbroken, mode })), THREE, `${source.key} ${source.format} ${jailbroken} ${mode}`);
      }
    }
  }
  const items = shareItems(ALT, { origin: ORIGIN });
  assert.equal(items[1].text, "https://alt.example/apps.json");
  assert.equal(items[2].link, `${ORIGIN}/add?url=${encodeURIComponent("https://alt.example/apps.json")}`);
  assert.equal(shareItems(APT, { origin: ORIGIN }).find((i) => i.kind === "copy").text, "https://repo.example/");
});

test("an app's page: the three entries, then every AltStore-format sideloader", () => {
  const items = shareItems(ALT, { app: true, appId: "com.x.y", origin: ORIGIN, jailbroken: false });
  assert.deepEqual(kinds(items), ["copy", "qr", "AltStore Classic", "AltStore", "SideStore", "Feather", "LiveContainer", "StikStore", "TrollApps"]);
  assert.equal(items.find((i) => i.label === "SideStore").url, `sidestore://source?url=${encodeURIComponent(ALT.uri)}`);
  for (const i of items.slice(3)) {
    assert.match(i.letter, /^[A-Z]$/);
    assert.match(i.color, /^#[0-9a-f]{6}$/);
  }
});

test("an app's page, APT source: the four managers on a jailbroken phone, none on one that isn't", () => {
  const app = { app: true, origin: ORIGIN };
  assert.deepEqual(kinds(shareItems(APT, { ...app, jailbroken: true })), ["copy", "qr", "Cydia", "Sileo", "Zebra", "Irisin"]);
  assert.deepEqual(kinds(shareItems(APT, { ...app, jailbroken: false })), ["copy", "qr"]);
  // A dist repo: only Irisin takes a suite.
  const dist = { key: "deb:https://apt.procurs.us/:iphoneos-arm64/1900", uri: "https://apt.procurs.us/", dist: "iphoneos-arm64/1900", components: ["main"] };
  assert.deepEqual(kinds(shareItems(dist, { ...app, jailbroken: true })), ["copy", "qr", "Irisin"]);
});

test("an app's page: other IPA formats get their own app first; nothing to share without an http URL", () => {
  const esign = { ...ALT, format: "esign" };
  assert.deepEqual(kinds(shareItems(esign, { app: true, origin: ORIGIN })).slice(0, 4), ["copy", "qr", "ESign", "AltStore Classic"]);
  assert.deepEqual(kinds(shareItems({ ...ALT, format: "scarlet" }, { app: true, origin: ORIGIN })), ["copy", "qr", "Scarlet"]);
  assert.deepEqual(shareItems({ key: "deb:file:///x:./", uri: "file:///x/" }, { origin: ORIGIN, jailbroken: true }), []);
  assert.deepEqual(shareItems(null), []);
  assert.equal(sourceUrlOf({ uri: "javascript:alert(1)" }), null);
});

test("B797, B805: inside LiveContainer the app page has no LiveContainer button: it drops both install and add-source", () => {
  const opts = { app: true, appId: "com.x.y", origin: ORIGIN, jailbroken: false, mode: "sideload" };
  for (const downloadURL of ["https://dl.example/a.ipa", null]) {
    const items = shareItems(ALT, { ...opts, downloadURL, guest: true });
    assert.deepEqual(items.filter((i) => i.url?.startsWith("livecontainer:")), [], String(downloadURL));
    // Every other button stays.
    assert.deepEqual(labels(items), labels(shareItems(ALT, { ...opts, guest: false })).filter((l) => l !== "LiveContainer"));
  }
});

test("F642: an app page's LiveContainer row installs the shown version; without an http(s) downloadURL it adds the source", () => {
  const opts = { app: true, appId: "com.x.y", origin: ORIGIN, jailbroken: false, mode: "sideload" };
  const row = (downloadURL, more) => shareItems(ALT, { ...opts, downloadURL, ...more }).find((i) => i.app === "LiveContainer");
  const ipa = "https://dl.example/My App.ipa?v=1&t=a#x";
  assert.equal(row(ipa).label, "Install in LiveContainer");
  assert.equal(row(ipa).url, `livecontainer://install?url=${encodeURIComponent(ipa)}`);
  assert.equal(row(ipa).letter, "L");
  assert.equal(row("http://dl.example/a.ipa").url, "livecontainer://install?url=http%3A%2F%2Fdl.example%2Fa.ipa");
  for (const none of [null, undefined, "", "file:///a.ipa", "a.ipa"]) {
    assert.equal(row(none).label, "LiveContainer", String(none));
    assert.equal(row(none).url, `livecontainer://source?url=${encodeURIComponent(ALT.uri)}`);
  }
  // Only LiveContainer's row changes.
  const without = shareItems(ALT, opts);
  const withIpa = shareItems(ALT, { ...opts, downloadURL: ipa });
  assert.deepEqual(withIpa.filter((i) => i.app !== "LiveContainer"), without.filter((i) => i.app !== "LiveContainer"));
  assert.equal(withIpa.length, without.length);
  assert.equal(row(ipa, { mode: "jailbreak", jailbroken: true }), undefined, "F194: no sideload tools in the jailbreak build");
});

test("F644: a row menu's LiveContainer installs the row's shown version, the app page's way", async () => {
  const { rowShareDownload } = await import("./browse.js");
  const v = (version, downloadURL, more) => ({ version, downloadURL, ...more });
  const pkg = (versions, tvos) => ({ row: { id: "com.x.y", tvos }, stanza: { kind: "ipa", ipa: { versions } } });
  const none = () => null; // nothing read from any IPA
  const two = pkg([v("2.0", "https://x/2.ipa"), v("1.0", "https://x/1.ipa")]);
  assert.equal(rowShareDownload({ version: "2.0" }, two, none), "https://x/2.ipa");
  assert.equal(rowShareDownload({ version: "1.0" }, two, none), "https://x/1.ipa");
  assert.equal(rowShareDownload({}, two, none), "https://x/2.ipa", "a row without a version shows the newest");
  assert.equal(rowShareDownload({ version: "9" }, two, none), null, "never another version than the row's");
  // Never the Apple TV build: the iPhone one of the same version, else none.
  const tv = v("2.0", "https://x/tv.ipa", { platform: "tvos" });
  assert.equal(rowShareDownload({ version: "2.0" }, pkg([tv, v("2.0", "https://x/ios.ipa")], true), none), "https://x/ios.ipa");
  assert.equal(rowShareDownload({ version: "2.0" }, pkg([tv], true), none), null);
  assert.equal(rowShareDownload({ version: "2.0" }, two, (url) => (url === "https://x/2.ipa" ? { platform: "tvos" } : null)), null, "the IPA's word wins");
  // B68: a remembered upgrade row brings its own IPA; no package at all leaves the source link.
  assert.equal(rowShareDownload({ version: "3.0", remembered: true, ipa: "https://x/3.ipa" }, two, none), "https://x/3.ipa");
  assert.equal(rowShareDownload({ version: "2.0" }, null, none), null);
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./browse.js", import.meta.url), "utf8");
  assert.match(src, /showShareFor\(source, \{ \.\.\.appOpts, downloadURL: rowShareDownload\(item, \(await appRowPkgOf\(item\)\)\.pkg\) \}\)/);
});

test("every app the hand-offs name has its own tile", () => {
  for (const app of ["Cydia", "Sileo", "Zebra", "Irisin", "AltStore Classic", "AltStore", "SideStore", "Feather", "LiveContainer", "StikStore", "TrollApps", "Scarlet", "ESign", "GBox"]) {
    assert.ok(APP_TILES[app], app);
  }
});

// ---- F194: the jailbreak build's sheet leaves out the sideload tools; Share on an app page's header ---------------

const SIDELOADERS = ["AltStore Classic", "AltStore", "SideStore", "Feather", "LiveContainer", "StikStore", "TrollApps", "Scarlet", "ESign", "GBox"];

test("F194: the jailbreak build lists no sideload-tool hand-offs; the sideload IPA and the website still do", () => {
  for (const app of SIDELOADERS) assert.ok(SIDELOAD_TOOLS.has(app), app);
  for (const app of ["Cydia", "Sileo", "Zebra", "Irisin"]) assert.ok(!SIDELOAD_TOOLS.has(app), app);
  for (const source of [ALT, { ...ALT, format: "esign" }, { ...ALT, format: "scarlet" }, { ...ALT, format: "gbox" }]) {
    const jb = shareItems(source, { app: true, origin: ORIGIN, jailbroken: true, mode: "jailbreak" });
    assert.deepEqual(kinds(jb), ["copy", "qr"], `${source.format ?? "altstore"}: Copy Link and the QR code only`);
    for (const mode of ["sideload", "site"]) {
      const opens = shareItems(source, { app: true, origin: ORIGIN, jailbroken: true, mode }).filter((i) => i.kind === "open");
      assert.ok(opens.length > 0, `${mode} keeps them`);
      assert.ok(opens.every((i) => SIDELOAD_TOOLS.has(i.label)));
    }
  }
  // The full list on an app page in the sideload IPA, as on the website.
  assert.deepEqual(kinds(shareItems(ALT, { app: true, origin: ORIGIN, jailbroken: false, mode: "sideload" })),
    ["copy", "qr", "AltStore Classic", "AltStore", "SideStore", "Feather", "LiveContainer", "StikStore", "TrollApps"]);
  // The APT managers stay in the jailbreak build.
  assert.deepEqual(kinds(shareItems(APT, { app: true, origin: ORIGIN, jailbroken: true, mode: "jailbreak" })), ["copy", "qr", "Cydia", "Sileo", "Zebra", "Irisin"]);
  // With no mode given it is the page's own (core/settings.js detectMode): no native bridge here, so the website's.
  assert.deepEqual(kinds(shareItems(ALT, { app: true, origin: ORIGIN })), kinds(shareItems(ALT, { app: true, origin: ORIGIN, mode: "site" })));
});

const fakeDom = () => (globalThis.document = fakeDocument()).body;
const all = (n, out = []) => { out.push(n); (n.children ?? []).forEach((c) => all(c, out)); return out; };

test("F194: the app page header's Share button opens the share sheet with the source's hand-offs", async () => {
  const saved = { document: globalThis.document, fetch: globalThis.fetch, localStorage: globalThis.localStorage };
  globalThis.fetch = () => Promise.reject(new Error("offline in tests")); // the apps' icons: letters instead
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  try {
    for (const [mode, expected] of [["sideload", [`Share ${NAME} link`, "Copy Source Link", "Add on Another Device", "AltStore Classic", "AltStore", "SideStore"]],
      ["jailbreak", [`Share ${NAME} link`, "Copy Source Link", "Add on Another Device"]]]) {
      const body = fakeDom();
      const b = headerShareButton(ALT, { app: true, appId: "com.x.y", origin: ORIGIN, mode });
      assert.equal(b.tagName, "BUTTON");
      for (const c of ["bar-button", "bar-icon", "share-button", "store-head-share"]) assert.ok(b.classList.contains(c), c);
      assert.equal(b.getAttribute("aria-label"), "Share");
      b.dispatch("click");
      const sheet = all(body).find((n) => n._cls?.has("share-sheet"));
      assert.ok(sheet, "the share sheet is open");
      const labels = all(sheet).filter((n) => n._cls?.has("share-label")).map((n) => n.textContent);
      assert.deepEqual(labels.slice(0, expected.length), expected, mode);
      if (mode === "jailbreak") assert.equal(labels.length, 3, "no sideload tools in the jailbreak build");
      else assert.ok(labels.includes("Feather"));
    }
    fakeDom();
    assert.equal(headerShareButton(null, { origin: ORIGIN }), null, "nothing to share, no button");
  } finally {
    Object.assign(globalThis, saved);
  }
});

test("F194: the app page puts Share on its header (storeHeader's action), not in the nav bar", async () => {
  const { readFileSync } = await import("node:fs");
  const alt = readFileSync(new URL("./altstore.js", import.meta.url), "utf8");
  const app = alt.slice(alt.indexOf("export function renderApp("), alt.indexOf("export function storeLookup("));
  assert.match(app, /storeHeader\(\{[^]*?action: headerShareButton\(source \?\? \{ key: pkg\.key \}, \{ app: true, appId: pkg\.row\?\.id \?\? pkg\.stanza\.package, appName: app\.name, appIcon: app\.iconURL, downloadURL: tvBadge\.hidden \? v\.downloadURL : null \}\)/);
  assert.doesNotMatch(app, /setSourceShare\(/, "one Share, on the header");
});

test("a tweak page has Share on its header too, opening the row menu's package sheet", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./browse.js", import.meta.url), "utf8");
  const page = src.slice(src.indexOf("async function renderPackage("));
  assert.match(page, /storeHeader\(\{[^]*?action: shareHeadButton\(\(\) => showPackageShare\(/);
});

test("F494: the own link tile is first and wears the site's own icon file, not the letter tile", () => {
  for (const app of [false, true]) {
    const items = shareItems(ALT, { app, appId: "com.x.y", origin: ORIGIN, jailbroken: false });
    assert.equal(items[0].kind, "link");
    assert.match(items[0].image, /^icons\/icon-(web-|lite-)?glossy-152\.png$/);
    assert.equal(items[1].label, "Copy Source Link");
  }
  assert.equal(ownIconFile(false, "site"), "icons/icon-web-glossy-152.png");
  assert.equal(ownIconFile(true, "sideload"), "icons/icon-lite-glossy-152.png");
  assert.equal(ownIconFile(true, "jailbreak"), "icons/icon-glossy-152.png");
});

test("F451: Share iFizBox link: a source's add link, an app's /app link", () => {
  const src = shareItems(ALT, { origin: ORIGIN, jailbroken: false }).find((i) => i.kind === "link");
  assert.equal(src.label, "Share iFizBox link");
  assert.equal(src.url, "https://ifizbox.com/add?url=https%3A%2F%2Falt.example%2Fapps.json");
  const app = shareItems(ALT, { app: true, appId: "com.x.y", origin: ORIGIN, jailbroken: false }).find((i) => i.kind === "link");
  assert.equal(app.url, "https://ifizbox.com/app?id=com.x.y&source=https%3A%2F%2Falt.example%2Fapps.json"); // F469
  assert.equal(shareItems(ALT, { app: true, origin: ORIGIN }).some((i) => i.kind === "link"), false);
});
