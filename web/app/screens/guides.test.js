// F157: User Guides as iOS 6 app pages: routes and titles, FAQ answer pages and their Next rows, step ticking kept
// per guide, Copy, and the lite set (Not Jailbroken) with no jailbreak guide or word in anything it renders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../fakes.test-helper.js";

// Home first, with no document (its screens style themselves at load when there is one).
const home = await import("./home.js");

globalThis.document = fakeDocument();

const all = (n, out = []) => { out.push(n); n.children.forEach((c) => all(c, out)); return out; };
const byClass = (n, c) => all(n).filter((x) => x._cls.has(c));
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

const g = await import("./guides.js");
const draw = (path, opts = {}) => { const body = document.createElement("div"); g.render(body, { tab: "home", path }, opts); return body; };

test("F157: guide routes and titles, full and lite", () => {
  assert.deepEqual(g.guideIds(false), ["faq", "copying", "openssh", "password"]);
  assert.deepEqual(g.guideIds(true), ["faq", "copying", "keep-bundle-id"]); // F237: where apps are signed
  assert.deepEqual(g.guideRows(undefined, false).map((r) => r.href),
    ["#/home/guides/faq", "#/home/guides/copying", "#/home/guides/openssh", "#/home/guides/password"]);
  assert.deepEqual(g.guideRows(undefined, true).map((r) => r.label), ["Frequently Asked Questions", "Copying Files to/from Device",
    "Notifications for Signed Apps"]);
  assert.equal(g.nav({ path: ["guides"] }, false).title, "User Guides");
  assert.equal(g.nav({ path: ["guides", "openssh"] }, false).title, "OpenSSH");
  assert.equal(g.nav({ path: ["guides", "password"] }, false).title, "Root Password");
  assert.equal(g.nav({ path: ["guides", "copying"] }, true).title, "Copying Files");
  assert.equal(g.nav({ path: ["guides", "faq", "app"] }, true).title, "FAQ");
  // lite has no OpenSSH or Root Password page: an old link shows the guide list
  assert.deepEqual(g.guidePage(["guides", "openssh"], true), { page: "list" });
  assert.deepEqual(g.guidePage(["guides", "password"], true), { page: "list" });
  assert.equal(g.guidePage(["guides", "faq", "tweak"], true).page, "guide", "a jailbreak answer is not in lite");
  assert.equal(g.guidePage(["guides", "faq", "tweak"], false).page, "answer");
  assert.equal(g.isLite("none"), true);
  assert.equal(g.isLite("iphoneos-arm64"), false);
});

test("a guide's package link picks a source to add: the right package, for this device, one Add Source can add", () => {
  const r = (id, uri, o = {}) => ({ id, archOk: o.archOk ?? true, repo: { uri, flat: o.flat ?? true, added: o.added ?? false } });
  const suite = r("openssh", "a", { flat: false }), flat = r("openssh", "b"), other = r("openssh", "c", { archOk: false });
  assert.equal(g.pickOutside([r("openssh-client", "x"), other, suite, flat], "openssh"), flat);
  assert.equal(g.pickOutside([other, suite], "openssh"), suite);
  assert.equal(g.pickOutside([flat], "openssh", () => true), null, "a source on the piracy list is never offered");
  const added = r("openssh", "d", { added: true, flat: false });
  assert.equal(g.pickOutside([flat, added], "openssh"), added, "an added source first");
  const unfit = r("openssh", "e", { added: true, archOk: false });
  assert.equal(g.pickOutside([flat, unfit], "openssh"), unfit, "even when Canister lists its build for another device");
});

test("F157: Home uses the lite guide rows while Not Jailbroken", async () => {
  const rows = home.homeLinks().find((s) => s.header === "User Guides").rows;
  // the tests run as the website with Settings > Device unset: Not Jailbroken
  assert.deepEqual(rows.map((r) => r.label), ["Frequently Asked Questions", "Copying Files to/from Device", "Notifications for Signed Apps",
    "Upgrading & Jailbreaking Help"]);
});

test("F157: the FAQ's groups, answer pages and their Next rows", () => {
  for (const lite of [false, true]) {
    const sections = g.faqSections(lite);
    assert.deepEqual(sections.map((s) => s.header), ["Getting Started", "Problems", "Sources"]);
    for (const s of sections) {
      for (const r of s.rows) {
        const id = r.href.split("/").at(-1);
        const a = g.answerFor(id, lite);
        assert.ok(a, id);
        assert.ok(a.a || a.steps?.length, id);
        for (const n of a.next) assert.ok(g.LINKS[n], `${id} -> ${n}`);
      }
    }
  }
  const full = g.FAQ.flatMap((f) => [...f.next, ...(f.liteNext ?? [])]);
  for (const place of ["device", "refresh", "installed", "add", "more", "help"]) assert.ok(full.includes(place), place);
  assert.equal(g.linkRow("device").href, "#/home/settings/device");
  assert.equal(g.linkRow("refresh").href, "#/sources");
  assert.equal(g.linkRow("installed").href, "#/installed");
  assert.equal(g.linkRow("add").href, "#/sources/manage/sources");
  assert.equal(g.linkRow("more").href, "#/sources/more");
  assert.equal(g.LINKS.more.label, "Find Sources");
  for (const lite of [false, true]) {
    for (const id of ["addsource", "moresources"]) {
      assert.match(g.answerFor(id, lite).a, /Find Sources.*tap ADD/, id);
      assert.doesNotMatch(g.answerFor(id, lite).a, /More Sources/, id);
    }
  }
  assert.equal(g.linkRow("help").href, "#/home/help");

  // an answer page: the question heading, the answer in a cell, then Next
  const page = draw(["guides", "faq", "package"]);
  assert.equal(byClass(page, "guide-q")[0].textContent, "A package won't install");
  assert.equal(byClass(page, "guide-num").length, 3, "numbered steps");
  const next = byClass(page, "group-header").find((h) => h.textContent === "Next");
  assert.ok(next);
  const hrefs = all(next.parentNode).filter((x) => x.href).map((x) => x.href);
  assert.deepEqual(hrefs, ["#/home/settings/device", "#/home/guides/faq/package/~sources"]); // B172: pushed
  const prose = draw(["guides", "faq", "expired"], { lite: true });
  assert.match(byClass(prose, "guide-text")[0].textContent, /Settings > Signing/);
});

test("F157: OpenSSH's steps tick green when tapped, remembered per guide", async () => {
  const store = memStore();
  let page = draw(["guides", "openssh"], { store });
  let badges = byClass(page, "guide-tick");
  assert.deepEqual(badges.map((b) => b.textContent), ["1", "2", "3", "4"]);
  assert.ok(badges.every((b) => !b._cls.has("is-done")));
  await badges[0].click();
  await badges[2].click();
  assert.ok(badges[0]._cls.has("is-done"));
  assert.equal(badges[0].getAttribute("aria-pressed"), "true");
  assert.deepEqual(JSON.parse(store.m.get("ifizbox.guideSteps.openssh")), [1, 3]);
  await badges[2].click(); // untick
  assert.ok(!badges[2]._cls.has("is-done"));
  // drawn again: still ticked; another guide keeps its own
  page = draw(["guides", "openssh"], { store });
  badges = byClass(page, "guide-tick");
  assert.deepEqual(badges.map((b) => b._cls.has("is-done")), [true, false, false, false]);
  assert.ok(byClass(draw(["guides", "password"], { store }), "guide-tick").every((b) => !b._cls.has("is-done")));
  assert.deepEqual([...g.doneSteps("openssh", { getItem: () => "not json" })], []);
  // step 1's Install row opens OpenSSH's package page; Log In has Still alpine? -> Root Password
  const links = all(page).filter((x) => x.href).map((x) => x.href);
  assert.ok(links.includes("#/search/package%3Aopenssh"), links.join());
  assert.ok(links.includes("#/home/guides/password"));
  assert.ok(page.textContent.includes("Still alpine?"));
});

test("F157: Copy puts the command on the clipboard and says Copied", async () => {
  const copied = [];
  const copy = async (t) => { copied.push(t); };
  const page = draw(["guides", "openssh"], { copy });
  const [ssh] = byClass(page, "guide-copy");
  assert.ok(byClass(page, "guide-term")[0].textContent.includes(g.SSH_EXAMPLE));
  await ssh.click();
  assert.deepEqual(copied, [g.SSH_EXAMPLE]);
  assert.equal(ssh.textContent, "Copied");
  const pw = draw(["guides", "password"], { copy });
  for (const b of byClass(pw, "guide-copy")) await b.click();
  assert.deepEqual(copied.slice(1), ["passwd", "sudo passwd root", "exit"]);
  assert.equal(byClass(pw, "guide-warning").length, 1, "one warning row");
  // the transcript holds the whole session, and has no Copy of its own
  const transcript = byClass(pw, "guide-term")[0];
  assert.match(transcript.textContent, /passwd.*sudo passwd root.*exit/s);
  assert.equal(byClass(transcript, "guide-copy").length, 0);
  // a failed copy doesn't claim Copied
  const failing = draw(["guides", "openssh"], { copy: async () => { throw new Error("denied"); } });
  const b = byClass(failing, "guide-copy")[0];
  await b.click();
  assert.equal(b.textContent, "Copy");
});

test("F157: Copying Files: two segments when jailbroken, the no-jailbreak page alone in lite", async () => {
  const page = draw(["guides", "copying"]);
  const segs = byClass(page, "store-segment");
  assert.deepEqual(segs.map((s) => s.textContent), ["Computer", "No Jailbreak"]);
  const panes = byClass(page, "guide-pane");
  assert.deepEqual(panes.map((p) => p.hidden), [false, true]);
  assert.doesNotMatch(page.textContent, /Filza/);
  await segs[1].click();
  assert.deepEqual(panes.map((p) => p.hidden), [true, false]);
  assert.ok(segs[1]._cls.has("selected"));
  for (const v of ["SFTP", "iPhone's IP", "mobile", "22", "Cyberduck", "WinSCP", "FileZilla"]) assert.ok(panes[0].textContent.includes(v), v);
  assert.ok(all(panes[0]).some((x) => x.href === "#/home/guides/openssh"));
  const lite = draw(["guides", "copying"], { lite: true });
  assert.equal(byClass(lite, "store-segmented").length, 0);
  for (const v of ["Files", "AirDrop", "LocalSend", "Finder", "Apple Devices", "PairDrop"]) assert.ok(lite.textContent.includes(v), v);
});

// Everything the lite build can render under guides/: no jailbreak guide, and no jailbreak-only word.
const JAILBREAK_WORDS = /jailbr|tweak|\bapt\b|Settings > Device|rootful|rootless|\bssh\b|openssh|root password|sudo|alpine|filza|respring|substrate|cydia\b/i;
test("F157: the lite build's rendered guides name nothing jailbreak-only", () => {
  const paths = [["guides"], ...g.guideIds(true).map((id) => ["guides", id]),
    ...g.faqFor(true).map((f) => ["guides", "faq", f.id]), ["guides", "openssh"], ["guides", "password"]];
  for (const p of paths) {
    const page = draw(p, { lite: true });
    const text = page.textContent;
    assert.ok(text.length > 20, p.join("/"));
    assert.doesNotMatch(text, JAILBREAK_WORDS, p.join("/"));
    const hrefs = all(page).filter((x) => x.href).map((x) => x.href).join(" ");
    assert.doesNotMatch(hrefs, /openssh|password|settings\/device|\/help/, p.join("/"));
    assert.doesNotMatch(g.nav({ path: p }, true).title, JAILBREAK_WORDS);
  }
  for (const f of g.faqFor(true)) assert.doesNotMatch(f.q, JAILBREAK_WORDS, f.id);
  // and the full set does carry them: the test would see them
  assert.match(draw(["guides", "faq", "kind"]).textContent, JAILBREAK_WORDS);
  assert.ok(g.faqFor(true).some((f) => f.q === "An app won't install"));
  assert.ok(g.faqFor(true).some((f) => f.q === "My certificate expired"));
  assert.ok(g.faqFor(true).some((f) => f.q === "Adding a source"));
});

// F176: Copying Files' rows that name an app or a computer each carry an icon (our own SVG glyph), iTunes File
// Sharing is gone, and both builds have a Mac, a Windows and a Linux row. Exempt, as they're not apps: the SFTP
// fields (Protocol, Server, User, Port) and the OpenSSH How-To link.
const NOT_APPS = /^(Protocol|Server|User|Port|OpenSSH Access How-To)$/;
const cellsOf = (n) => byClass(n, "cell");
const labelOf = (c) => byClass(c, "cell-label")[0].textContent;
const iconOf = (c) => byClass(c, "cell-icon")[0];
const systemRows = (n) => cellsOf(n).filter((c) => ["Mac", "Windows", "Linux"].includes(labelOf(c)));

test("F176: every Copying Files app row has an icon, our own glyph", () => {
  const pages = [draw(["guides", "copying"]), draw(["guides", "copying"], { lite: true })];
  let n = 0;
  for (const page of pages) {
    for (const c of cellsOf(page)) {
      if (NOT_APPS.test(labelOf(c))) continue;
      const icon = iconOf(c);
      assert.ok(icon, `${labelOf(c)} has an icon`);
      const img = all(icon).find((x) => x.tagName === "IMG");
      assert.ok(img?.src.startsWith("data:image/svg+xml"), `${labelOf(c)}: an SVG glyph`);
      assert.ok(icon.textContent.length, `${labelOf(c)}: a letter under it`);
      n++;
    }
  }
  assert.ok(n >= 15, `counted ${n}`);
  for (const id of ["Files", "AirDrop", "LocalSend"]) {
    const c = cellsOf(pages[1]).find((x) => labelOf(x) === id);
    assert.ok(c && iconOf(c), id);
  }
  // each glyph is a whole SVG tile: no outside images, no text in it
  for (const id of g.GLYPH_IDS) {
    const svg = g.glyphSvg(id);
    assert.match(svg, /^<svg [^>]*viewBox='0 0 58 58'>.*<\/svg>$/s, id);
    assert.doesNotMatch(svg, /href|<text|<image/, id);
  }
});

test("F176: no iTunes File Sharing; Mac, Windows and Linux rows in both builds", () => {
  const full = draw(["guides", "copying"]);
  const lite = draw(["guides", "copying"], { lite: true });
  for (const page of [full, lite]) assert.doesNotMatch(page.textContent, /iTunes File Sharing/i);
  const sub = (page, label, i = 0) => byClass(systemRows(page).filter((c) => labelOf(c) === label)[i], "cell-subtitle")[0].textContent;
  // lite: From a Computer, one row per system
  assert.deepEqual(systemRows(lite).map(labelOf), ["Mac", "Windows", "Linux"]);
  assert.match(sub(lite, "Mac"), /Finder.*sidebar.*Files.*10\.15/);
  assert.match(sub(lite, "Windows"), /Apple Devices.*Microsoft Store.*Files.*LocalSend/);
  assert.match(sub(lite, "Linux"), /LocalSend.*PairDrop.*ifuse --documents <bundle id> <dir>/);
  assert.match(lite.textContent, /pairdrop\.net/);
  assert.match(lite.textContent, /On Every System/);
  assert.match(lite.textContent, /only apps that share their documents/);
  // jailbroken: the Computer segment's SFTP apps per system, then the No Jailbreak segment's own three
  assert.deepEqual(systemRows(full).map(labelOf), ["Mac", "Windows", "Linux", "Mac", "Windows", "Linux"]);
  assert.match(sub(full, "Mac"), /Cyberduck.*FileZilla/);
  assert.match(sub(full, "Windows"), /WinSCP.*FileZilla/);
  assert.match(sub(full, "Linux"), /sftp:\/\/.*FileZilla/);
  assert.match(sub(full, "Windows", 1), /Apple Devices/);
  for (const v of ["SFTP", "iPhone's IP", "mobile", "22"]) assert.ok(full.textContent.includes(v), v);
});

test("F237: Notifications for Signed Apps: R25's steps, opened from Settings > Signing and Custom Install in any mode", () => {
  assert.equal(g.keepGuideHref(), "#/home/guides/keep-bundle-id");
  assert.equal(g.guidePage(["guides", "keep-bundle-id"], false).page, "guide", "linked: opens in the jailbreak mode too");
  assert.equal(g.guideIds(false).includes("keep-bundle-id"), false, "but not listed where nothing is signed");
  assert.equal(g.nav({ path: ["guides", "keep-bundle-id"] }, true).title, "Notifications");
  const page = draw(["guides", "keep-bundle-id"], { lite: true, store: { getItem: () => null, setItem: () => {} } });
  assert.deepEqual(byClass(page, "guide-step-title").map((t) => t.textContent),
    ["Make an App ID with Push", "Give It App Groups", "Register Your iPhones", "Make an Ad Hoc Profile", "Import It",
      "Install the App", "When the App ID Changes"]);
  assert.match(page.textContent, /explicit App ID.*Ad Hoc/);
  assert.match(page.textContent, /Tick Push Notifications/);
  assert.match(page.textContent, /UDID/);
  assert.match(page.textContent, /delete it first/);
  assert.ok(page.textContent.includes("Settings > Signing"));
});

// C15: the sideload build merged the page into Installation & Signing: its texts and Next rows say so; the website
// and the jailbreak app keep "Settings > Signing". The links stay #settings/signing either way.
test("C15: the signing page is named the build's way in answers, steps and rows", () => {
  const was = globalThis.ifizboxNative;
  globalThis.ifizboxNative = { mode: "sideload" };
  try {
    const answer = draw(["guides", "faq", "app"], { lite: true });
    assert.ok(answer.textContent.includes("Settings > Installation & Signing: check the certificate"));
    assert.equal(answer.textContent.includes("Settings > Signing"), false);
    const guide = draw(["guides", "keep-bundle-id"], { lite: true, store: { getItem: () => null, setItem: () => {} } });
    assert.ok(guide.textContent.includes("Settings > Installation & Signing: Replace Certificate"));
    assert.equal(guide.textContent.includes("Settings > Signing"), false);
    assert.equal(g.linkRow("signing").label, "Settings > Installation & Signing");
    assert.equal(g.linkRow("signing").href, "#/home/settings/signing");
  } finally {
    globalThis.ifizboxNative = was;
  }
  assert.equal(g.linkRow("signing").label, "Settings > Signing", "website");
  assert.equal(g.linkRow("signing", "jailbreak").label, "Settings > Signing");
});

// Notifications for Signed Apps says how push works now: the Info.plist ID gets it whoever signed, one App ID with
// Push covers every app, a signing service's profile works, and a renamed copy loses its notifications.
test("Notifications guide: one Push App ID for every app, any signer, renamed copies lose it", () => {
  const page = draw(["guides", "keep-bundle-id"], { lite: true, store: { getItem: () => null, setItem: () => {} } });
  const text = page.textContent;
  assert.match(text, /whoever signed it/);
  assert.match(text, /One such App ID covers every app/);
  assert.match(text, /signing service's \.p12 and Push profile/);
  assert.match(text, /development profile gets test pushes only/);
  assert.match(text, /renamed copy and gets no notifications/);
  assert.match(text, /enough for every app's notifications/);
  assert.equal(text.includes("One App ID per app:"), false, "no longer reads as one App ID per app being needed");
});

// The API key's own profiles (Apple Developer Account) make one App ID per app: the guide says that route exists and
// that per-app IDs only keep keychains and App Groups apart, beside the one Push App ID that covers every app.
test("Notifications guide: the API key route makes a per-app App ID, said the build's way", () => {
  const store = { getItem: () => null, setItem: () => {} };
  const text = draw(["guides", "keep-bundle-id"], { lite: true, store }).textContent;
  assert.ok(text.includes("Settings > Signing > Apple Developer Account"));
  assert.match(text, /makes that per-app App ID and its Ad Hoc profile itself/);
  assert.match(text, /keychains and App Groups apart/);
  const was = globalThis.ifizboxNative;
  globalThis.ifizboxNative = { mode: "sideload" };
  try {
    const lite = draw(["guides", "keep-bundle-id"], { lite: true, store }).textContent;
    assert.ok(lite.includes("Settings > Installation & Signing > Apple Developer Account"));
  } finally {
    globalThis.ifizboxNative = was;
  }
});

// D15: the guide matches docs/developer-account.md step 3: groups made and assigned, both notification capabilities,
// the website-only extras, and a changed App ID means a new profile, imported, and a re-sign.
test("D15: Notifications guide: App Groups assigned, Communication + Time Sensitive, remake after App ID changes", () => {
  const text = draw(["guides", "keep-bundle-id"], { lite: true, store: { getItem: () => null, setItem: () => {} } }).textContent;
  assert.match(text, /Push Notifications, App Groups, Communication Notifications and Time Sensitive Notifications/);
  assert.match(text, /group\.com\.yourname\.apps\.1/);
  assert.match(text, /Make five \(\.1 to \.5\)/);
  assert.match(text, /App Groups > Configure, select them all/);
  assert.match(text, /App Services tab, WeatherKit/);
  assert.match(text, /can't make groups or turn on the two notification capabilities/);
  assert.match(text, /makes every profile made from it invalid/);
  assert.match(text, /Make the Ad Hoc profile again, import the new one into Settings > Signing/);
  assert.match(text, /re-sign the apps/);
  assert.equal(text.includes("only needs Push"), false, "Push alone is no longer said to be enough");
});

// F277: Use an App Store Connect API Key, opened from the Apple Developer Account group's footer only.
test("F277: the API key guide: where the key is made, the one download, the Issuer ID; listed nowhere", () => {
  assert.equal(g.ascGuideHref(), "#/home/guides/asc-key");
  assert.equal(g.guideIds(true).includes("asc-key") || g.guideIds(false).includes("asc-key"), false);
  assert.equal(g.guidePage(["guides", "asc-key"], false).page, "guide");
  assert.equal(g.guidePage(["guides", "asc-key"], true).page, "guide");
  const page = draw(["guides", "asc-key"], { lite: true, store: { getItem: () => null, setItem: () => {} } });
  assert.deepEqual(byClass(page, "guide-step-title").map((t) => t.textContent),
    ["Open the API Keys", "Make a Key", "Download It", "Copy the Issuer ID", "Add It", "What Each App Gets"]);
  assert.match(page.textContent, /App Groups come out empty/); // what the capabilities step says (core/asc.js APP_ID_CAPS)
  const t = page.textContent;
  assert.match(t, /Users and Access > Integrations > App Store Connect API > Team Keys/);
  assert.match(t, /Access: Admin/);
  assert.match(t, /AuthKey_<Key ID>\.p8/);
  assert.match(t, /only once/);
  assert.match(t, /above the keys/);
  assert.match(t, /Add API Key/);
});
