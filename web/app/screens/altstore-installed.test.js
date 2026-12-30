// B483: an app page from another source than the installed app's (fastsign's modded X while AppTesters' X is
// installed, same bundle ID) reads as not installed: Install, no Installed rows, no Modify sheet. The installed app's
// own source still gets Modify.
import { test } from "node:test";
import assert from "node:assert/strict";
import { trackingSection, appPageAction, appPageJob, appVersionInstalled, markToggle, appUpgradeOn, navHooks } from "./altstore.js";
import { memoryAppStore, pageInstall } from "../core/installed.js";
import { createAppQueue, appUpgradeShown } from "../core/appqueue.js";
import { pageHandle } from "../nav/go.js";
import { fakeDocument, withDocument } from "../fakes.test-helper.js";

const fakeElement = (tag) => fakeDocument().createElement(tag);

const ID = "com.x.twitter";
const appOf = (url, name) => ({ bundleIdentifier: ID, name, sourceUrl: url, sourceName: name, iconURL: null,
  versions: [{ version: "2.0", downloadURL: `${url}/x2.ipa` }, { version: "1.0", downloadURL: `${url}/x1.ipa` }] });
const pkgOf = (app) => ({ key: `alt:${app.sourceUrl}`, row: { id: ID }, stanza: { kind: "ipa", ipa: app } });
const TESTERS = pkgOf(appOf("https://appt.example/apps.json", "AppTesters"));
const FASTSIGN = pkgOf(appOf("https://fastsign.example/apps.json", "fastsign"));
const testersRecord = () => ({ id: ID, name: "X", version: "1.0", key: TESTERS.key, source: TESTERS.stanza.ipa.sourceUrl });

const navFor = (body) => {
  const item = fakeElement("div");
  const right = fakeElement("div");
  right.className = "nav-right";
  const button = fakeElement("button");
  button.className = "bar-button";
  button.textContent = "Install";
  right.append(button);
  item.append(right);
  pageHandle(item, body);
  return button;
};

const pageOf = async (doc, pkg, { records = [testersRecord()], signed = null } = {}) => {
  const mem = memoryAppStore(records);
  const body = fakeElement("div");
  doc.body.append(body);
  const nav = navFor(body);
  const box = trackingSection(pkg.stanza.ipa, pkg, null, body, { store: async () => mem, signedOf: async (id) => (id === ID ? signed : null) });
  body.append(box);
  await box.drawn;
  const labels = [...box.querySelectorAll(".group")].flatMap((g) => g.textContent ? [g.textContent] : []).join(" ");
  return { nav, box, labels, body };
};

test("B483 trackingSection: AppTesters' X recorded, fastsign's page reads Install with no Installed rows", async () => {
  await withDocument(async (doc) => {
    const p = await pageOf(doc, FASTSIGN);
    assert.equal(p.nav.textContent, "Install");
    assert.equal(p.labels.includes("Installed Version"), false, "no Installed Version row");
    assert.equal(p.box.querySelector(".group-footer")?.textContent.startsWith("Installed it another way?"), true);
  });
});

test("B483 trackingSection: AppTesters' own page still reads installed (Modify, Installed Version 1.0)", async () => {
  await withDocument(async (doc) => {
    const p = await pageOf(doc, TESTERS);
    assert.equal(p.nav.textContent, "Modify");
    assert.ok(p.labels.includes("Installed Version"));
  });
});

test("B483 trackingSection: a signature credited to AppTesters counts on its page only", async () => {
  await withDocument(async (doc) => {
    const signed = { bundleId: ID, version: "1.0", credit: { name: "X", source: TESTERS.stanza.ipa.sourceUrl, key: TESTERS.key } };
    assert.equal((await pageOf(doc, FASTSIGN, { records: [], signed })).nav.textContent, "Install");
    assert.equal((await pageOf(doc, TESTERS, { records: [], signed })).nav.textContent, "Modify");
  });
});

const modifyBase = (records) => {
  const mem = memoryAppStore(records);
  const queued = [];
  const asked = [];
  return { queued, asked, opts: { queue: createAppQueue(), mode: "sideload", ready: async () => true, store: async () => mem,
    signedOf: async () => null, add: (j) => queued.push(j), tweaks: async () => true, warn: async () => "install",
    ask: async (o) => { asked.push(o.buttons); return -1; } } };
};

test("B483 appPageAction: fastsign's Install queues a fresh install, no Modify sheet; AppTesters' gets Modify", async () => {
  const f = modifyBase([testersRecord()]);
  assert.equal(await appPageAction(FASTSIGN, null, f.opts), true);
  assert.deepEqual(f.asked, [], "no Modify sheet");
  assert.equal(f.queued.length, 1);
  assert.equal(f.queued[0].installed ?? null, null, "queued as a fresh install");

  const t = modifyBase([testersRecord()]);
  assert.equal(await appPageAction(TESTERS, null, t.opts), true);
  assert.equal(t.asked.length, 1, "Modify sheet");
  assert.ok(t.asked[0].some((b) => /^Upgrade/.test(b)), "it offers Upgrade");
  assert.equal(t.queued.length, 0);
});

test("B483 appPageJob and appVersionInstalled: another source's record is not this page's install", async () => {
  const store = async () => memoryAppStore([testersRecord()]);
  const job = await appPageJob(FASTSIGN, null, { mode: "sideload", store, warn: async () => "install" });
  assert.equal(job.installed ?? null, null);
  assert.equal(await appVersionInstalled(FASTSIGN.stanza.ipa, { store, signedOf: async () => null, key: FASTSIGN.key }), null);
  assert.equal(await appVersionInstalled(TESTERS.stanza.ipa, { store, signedOf: async () => null, key: TESTERS.key }), "1.0");
});

test("B483 markToggle: outline on fastsign's page, filled on AppTesters'", async () => {
  await withDocument(async () => {
    const store = async () => memoryAppStore([testersRecord()]);
    const f = markToggle(FASTSIGN.stanza.ipa, FASTSIGN, null, { store, signedOf: async () => null });
    await f.refreshed;
    assert.equal(f.classList.contains("is-marked"), false);
    const t = markToggle(TESTERS.stanza.ipa, TESTERS, null, { store, signedOf: async () => null });
    await t.refreshed;
    assert.equal(t.classList.contains("is-marked"), true);
  });
});

test("B483 pageInstall: records and signatures by their own source; no source of their own keeps counting", () => {
  const rec = testersRecord();
  assert.equal(pageInstall([rec], ID, null, TESTERS.key).rec, rec);
  assert.equal(pageInstall([rec], ID, null, FASTSIGN.key).rec, null);
  // an older record with only its source URL: ownKey falls back to the source's key
  assert.equal(pageInstall([{ id: ID, source: TESTERS.stanza.ipa.sourceUrl }], ID, null, FASTSIGN.key).rec, null);
  const bare = { id: ID, version: "1.0" };
  assert.equal(pageInstall([bare], ID, null, FASTSIGN.key).rec, bare, "no source of its own: nothing says it's another app");
  assert.equal(pageInstall([rec], ID, null, null).rec, rec, "no page key: as recordOf");
  // a signature with no credit follows the record it stands for
  const signed = { bundleId: ID, version: "1.0" };
  assert.equal(pageInstall([rec], ID, signed, FASTSIGN.key).signed, null);
  assert.equal(pageInstall([rec], ID, signed, TESTERS.key).signed, signed);
  assert.equal(pageInstall([], ID, signed, FASTSIGN.key).signed, signed, "no credit, no record: counts");
  // a credit wins over the record
  const credited = { ...signed, credit: { name: "X", source: FASTSIGN.stanza.ipa.sourceUrl, key: FASTSIGN.key } };
  assert.equal(pageInstall([rec], ID, credited, FASTSIGN.key).signed, credited);
});

// F505: an installed app with a newer version out: the nav bar draws the blue Upgrade and the gear (browse.js).
test("F505 appUpgradeShown: installed and older than the newest, not queued", () => {
  assert.equal(appUpgradeShown({ installed: "1.0", newest: "2.0" }), true);
  assert.equal(appUpgradeShown({ installed: "2.0", newest: "2.0" }), false, "up to date");
  assert.equal(appUpgradeShown({ installed: null, newest: "2.0" }), false, "not installed");
  assert.equal(appUpgradeShown({ installed: "", newest: "2.0" }), false, "version unknown");
  assert.equal(appUpgradeShown({ queued: true, installed: "1.0", newest: "2.0" }), false, "queued: Modify");
});

test("F505 trackingSection: an installed app with an update out asks for the Upgrade; up to date does not", async () => {
  await withDocument(async (doc) => {
    const seen = [];
    navHooks.decorate = (body, b) => seen.push(b.textContent);
    globalThis.ifizboxNative = { mode: "sideload" }; // the website has no one-tap queue: it keeps Modify
    try {
      const old = await pageOf(doc, TESTERS); // installed 1.0, the source has 2.0
      assert.equal(appUpgradeOn(old.body), true);
      assert.equal(old.nav.textContent, "Modify");
      assert.deepEqual(seen, ["Modify"], "the page's nav bar is decorated");
      const current = await pageOf(doc, TESTERS, { records: [{ ...testersRecord(), version: "2.0" }] });
      assert.equal(appUpgradeOn(current.body), false);
      assert.equal(appUpgradeOn((await pageOf(doc, FASTSIGN)).body), false, "another source's app: Install");
    } finally { navHooks.decorate = null; delete globalThis.ifizboxNative; }
  });
});

// B835: a refresh draws an open page again (B561) while the old version's section may still be reading: the old one
// ending last must not put plain Modify back over the new one's Upgrade.
const gate = () => { let open; const wait = new Promise((res) => { open = res; }); return { wait, open }; };

test("B835 trackingSection: the old version's slower draw, ending last, leaves the redrawn page's Upgrade", async () => {
  await withDocument(async (doc) => {
    globalThis.ifizboxNative = { mode: "sideload" };
    try {
      const mem = memoryAppStore([testersRecord()]); // installed 1.0
      const body = fakeElement("div");
      doc.body.append(body);
      const nav = navFor(body);
      const slow = gate();
      const section = (versions, signedOf) => {
        const app = { ...TESTERS.stanza.ipa, versions };
        const box = trackingSection(app, pkgOf(app), null, body, { store: async () => mem, signedOf });
        body.replaceChildren(box);
        return box;
      };
      const versions = TESTERS.stanza.ipa.versions;
      const old = section(versions.slice(1), async () => { await slow.wait; return null; }); // the source before: 1.0 newest
      await section(versions, async () => null).drawn; // the refresh: 2.0 is out
      assert.equal(appUpgradeOn(body), true);
      nav.textContent = "Upgrade"; // as browse.js decorateUpgrade draws it
      slow.open();
      await old.drawn;
      assert.equal(appUpgradeOn(body), true, "the page still asks for Upgrade");
      assert.equal(nav.textContent, "Upgrade", "the old draw leaves the nav button alone");
    } finally { delete globalThis.ifizboxNative; }
  });
});

test("B835 trackingSection: of two draws of one section, the one asked last wins", async () => {
  await withDocument(async (doc) => {
    globalThis.ifizboxNative = { mode: "sideload" };
    try {
      let records = [{ ...testersRecord(), version: "2.0" }];
      const slow = gate();
      let calls = 0;
      const body = fakeElement("div");
      doc.body.append(body);
      navFor(body);
      // the first draw reads the records as they were (2.0, up to date) and ends after the second (1.0)
      const store = async () => { const now = records; if (calls++ === 0) await slow.wait; return memoryAppStore(now); };
      const box = trackingSection(TESTERS.stanza.ipa, TESTERS, null, body, { store, signedOf: async () => null });
      body.append(box);
      await new Promise((res) => setTimeout(res, 0));
      records = [testersRecord()];
      await box.redraw();
      assert.equal(appUpgradeOn(body), true);
      slow.open();
      await box.drawn;
      assert.equal(appUpgradeOn(body), true);
    } finally { delete globalThis.ifizboxNative; }
  });
});

test("F505 trackingSection: the website keeps Modify for an app with an update", async () => {
  await withDocument(async (doc) => {
    assert.equal(appUpgradeOn((await pageOf(doc, TESTERS)).body), false);
  });
});
