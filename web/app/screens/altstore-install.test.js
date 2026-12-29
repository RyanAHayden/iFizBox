// F643: an app whose source entry says marketplaceID LiveContainer: Install opens LiveContainer's install link in the
// sideload app and on the website, with a footer saying so. Any other marketplaceID, or none, changes nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installRows, installSections, siteTooBigApp, LIVECONTAINER_FOOTER } from "./altstore.js";
import { parseSource, appStanza, livecontainerInstallUrl } from "../core/altstore.js";
import { appJob } from "../core/appqueue.js";
import { IPA_FOOTER } from "../core/ipainstall.js";
import { NAME } from "../brand.js";

const IPA = "https://example.com/dl/live exec&32.ipa";
const source = (marketplaceID) => ({ name: "S", apps: [{ name: "LiveExec32", bundleIdentifier: "com.example.exec",
  ...(marketplaceID === undefined ? {} : { marketplaceID }),
  versions: [{ version: "1.0", downloadURL: IPA, size: 5 }, { version: "0.9", downloadURL: IPA.replace("live", "old"), size: 5 }] }] });
const appOf = (marketplaceID) => parseSource("altstore", source(marketplaceID)).apps[0];
const rowsOf = (app, opts = {}, v = app.versions[0]) => {
  const opened = [], recorded = [], signed = [];
  const out = installRows(v, "https://example.com/apps.json", () => {}, () => recorded.push(1), null, app.name,
    { open: (u) => opened.push(u), sign: async (o) => { signed.push(o); }, site: false, custom: true, jailbreak: false, ...opts });
  return { ...out, opened, recorded, signed };
};
const labels = (rows) => rows.map((r) => r.label);
const LINK = `livecontainer://install?url=${encodeURIComponent("https://example.com/dl/live%20exec&32.ipa")}`;

test("marked: Install opens LiveContainer's link, on the sideload app and the website", async () => {
  for (const opts of [{}, { site: true, custom: false }]) {
    const r = rowsOf(appOf("LiveContainer"), opts);
    assert.deepEqual(labels(r.rows), ["Install", "Download IPA"]);
    assert.ok(!r.gated);
    await r.rows[0].onClick();
    assert.deepEqual(r.opened, [LINK]);
    assert.deepEqual(r.signed, []); // nothing signed here
    assert.deepEqual(r.recorded, []); // not on the Installed list: it lives inside LiveContainer
    const [group] = installSections(r.rows, { livecontainer: Boolean(r.options.livecontainer), local: !opts.site });
    assert.equal(group.footer, LIVECONTAINER_FOOTER);
    assert.match(group.footer, /development certificate/); // B800
  }
});

test("marked: an older version installs that version's IPA, and the website's size cap doesn't apply", async () => {
  const app = appOf("LiveContainer");
  const r = rowsOf(app, {}, app.versions[1]);
  await r.rows[0].onClick();
  assert.deepEqual(r.opened, [livecontainerInstallUrl(app.versions[1].downloadURL)]);
  assert.equal(siteTooBigApp({ ...app.versions[0], size: 1e12 }, { site: true }), false);
});

test("unmarked and another marketplaceID: nothing changes", () => {
  for (const id of [undefined, "", "com.example.market", "livecontainer"]) {
    const r = rowsOf(appOf(id));
    assert.equal(r.options.livecontainer, undefined);
    assert.deepEqual(labels(r.rows), ["Install", "Custom Install", "Download IPA"]);
    assert.equal(r.rows[0].subtitle, "Signed with your certificate");
    assert.equal(siteTooBigApp({ ...appOf(id).versions[0], size: 1e12 }, { site: true }), true);
  }
});

test("jailbreak build: a marked app installs as any other", () => {
  const r = rowsOf(appOf("LiveContainer"), { jailbreak: true, custom: false });
  assert.equal(r.rows[0].subtitle, "With the jailbreak");
  assert.equal(installSections(r.rows, { jailbreak: true, livecontainer: true })[0].footer, IPA_FOOTER);
});

test("B797: inside LiveContainer, the footer says what to do and Install doesn't open the link it drops", async () => {
  const alerts = [];
  const r = rowsOf(appOf("LiveContainer"), { guest: true, warn: async (a) => { alerts.push(a); return { index: 0 }; } });
  assert.deepEqual(labels(r.rows), ["Install", "Download IPA"]);
  assert.equal(r.rows[0].subtitle, "Not from inside LiveContainer");
  const [group] = installSections(r.rows, { livecontainer: true, guest: true, local: true });
  assert.equal(group.footer, `Add it in LiveContainer itself, or with ${NAME} from the Home Screen.`);
  // the nav bar's Install and Version History run the same row: it says so, and opens nothing
  await r.rows[0].onClick();
  assert.deepEqual(r.opened, []);
  assert.deepEqual(r.signed, []);
  assert.deepEqual(r.recorded, []);
  assert.equal(alerts[0].message, group.footer);
});

test("B797: an unmarked app inside LiveContainer is unchanged", () => {
  const r = rowsOf(appOf(undefined), { guest: true });
  assert.equal(r.rows[0].subtitle, "Signed with your certificate");
});

test("a marked app is never queued to be signed; an unmarked one is", () => {
  const pkg = (id) => ({ key: "alt:x", row: { id: "com.example.exec" }, stanza: appStanza(appOf(id), { url: "https://example.com/apps.json" }) });
  for (const mode of ["sideload", "site"]) assert.equal(appJob(pkg("LiveContainer"), { mode }), null);
  assert.ok(appJob(pkg("LiveContainer"), { mode: "jailbreak" }));
  assert.ok(appJob(pkg("other.market"), { mode: "sideload" }));
  assert.ok(appJob(pkg(undefined), { mode: "sideload" }));
});
