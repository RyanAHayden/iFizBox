// F647: node --test web/app/signing/keep-storage.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { askToKeep, keepWarning, KEEP_WARNING } from "./keep-storage.js";
import { certificateFooter, siteCertificateText, CERT_NONE_FOOTER, CERT_SITE_FOOTER } from "../screens/settings.js";

const fake = ({ persisted = false, grant = false } = {}) => {
  const s = { calls: 0, on: persisted };
  s.persisted = async () => s.on;
  s.persist = async () => { s.calls++; s.on = s.on || grant; return s.on; };
  return s;
};

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const tab = (userAgent = SAFARI, extra = {}) => ({ navigator: { userAgent, ...extra }, matchMedia: () => ({ matches: false }) });

test("persist is asked once", async () => {
  const storage = fake();
  await Promise.all([askToKeep({ storage }), askToKeep({ storage })]);
  await askToKeep({ storage });
  assert.equal(storage.calls, 1);
});

test("already kept: not asked; no StorageManager or a failing one: nothing thrown", async () => {
  const storage = fake({ persisted: true });
  await askToKeep({ storage });
  assert.equal(storage.calls, 0);
  await askToKeep({ storage: undefined });
  await askToKeep({ storage: { persist: async () => { throw new Error("no"); } } });
});

test("the warning shows in a Safari tab whose storage isn't persisted", async () => {
  assert.equal(await keepWarning({ storage: fake(), win: tab() }), KEEP_WARNING);
  assert.equal(await keepWarning({ storage: undefined, win: tab() }), KEEP_WARNING);
  assert.equal(await keepWarning({ storage: fake(), win: tab(IPAD, { maxTouchPoints: 5 }) }), KEEP_WARNING);
});

test("no warning when persisted", async () => {
  assert.equal(await keepWarning({ storage: fake({ persisted: true }), win: tab() }), null);
});

test("no warning in the Home Screen app, the apps, another browser or a desktop", async () => {
  const storage = fake();
  for (const win of [tab(SAFARI, { standalone: true }), { ...tab(), matchMedia: () => ({ matches: true }) },
    { ...tab(), ifizboxApp: true }, tab(SAFARI.replace("Version/26.0", "CriOS/140.0")), tab(IPAD, { maxTouchPoints: 0 }),
    tab("Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36")]) {
    assert.equal(await keepWarning({ storage, win }), null);
  }
});

test("the warning waits for the ask a save just made", async () => {
  const storage = fake({ grant: true });
  askToKeep({ storage });
  assert.equal(await keepWarning({ storage, win: tab() }), null);
});

test("the certificate footer: a problem, else the warning (with or without a certificate), else the usual words", () => {
  const foot = (has, problems, keep) => certificateFooter({ has, ...siteCertificateText(problems, keep) });
  assert.equal(foot(true, ["Expired."], KEEP_WARNING), "Expired.");
  assert.equal(foot(true, [], KEEP_WARNING), KEEP_WARNING);
  assert.equal(foot(false, [], KEEP_WARNING), KEEP_WARNING);
  assert.equal(foot(true, [], null), CERT_SITE_FOOTER);
  assert.equal(foot(false, [], null), CERT_NONE_FOOTER);
});
