// B792: a revoked certificate on This iPhone's page (never green Ready to Install) and on the Certificate page.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, tick } from "../nav/fakedom.test-helper.js";
import { cellsOf } from "../nav/pagestate.js";
import { drawInstallation, forgetStatus, hudHooks } from "./installroute.js";
import { certificateRows } from "./settings.js";

let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = fakeDocument(); forgetStatus(); });
afterEach(() => { globalThis.document = saved; forgetStatus(); });
hudHooks.show = () => () => {};

const PAIRED_ON = { paired: "rp", pairOnPhone: true, otherVPN: false, vpn: { available: true, tested: true } };
const identity = (revoked) => ({ name: "Dev Cert", team: "ABCDE12345", serial: "0A", expires: "2027-12-01T00:00:00Z",
  ...(revoked ? { revocation: { status: "revoked", checked: new Date().toISOString() } } : {}) });
const bridge = (signing) => ({ call: (m) => (m === "signing.status" ? signing() : Promise.resolve(m === "idevice.status" ? PAIRED_ON : null)) });
const store = { get: () => "iphone", set: () => {} };
const labels = (page) => cellsOf(page).map((c) => c.label);
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); };

// first in the file: nothing has read signing.status yet in this run
test("This iPhone page: no Ready to Install before signing.status first answers", async () => {
  let answer;
  const page = fakePage();
  drawInstallation(page, "iphone", { store, native: bridge(() => new Promise((r) => { answer = r; })) });
  await settle();
  assert.ok(!labels(page).includes("Ready to Install"), labels(page).join(" | "));
  answer({ identity: identity(true) });
  await settle();
  assert.ok(labels(page).includes("Certificate Revoked"), labels(page).join(" | "));
});

test("This iPhone page: a revoked certificate says so, never Ready to Install; replaced turns back", async () => {
  let revoked = true;
  const native = bridge(async () => ({ identity: identity(revoked) }));
  const page = fakePage();
  await drawInstallation(page, "iphone", { store, native });
  await settle();
  assert.ok(labels(page).includes("Certificate Revoked"), labels(page).join(" | "));
  assert.ok(labels(page).includes("Replace Certificate"));
  assert.ok(!labels(page).includes("Ready to Install"));
  revoked = false;
  await drawInstallation(page, "iphone", { store, native });
  await settle();
  assert.ok(labels(page).includes("Ready to Install"), labels(page).join(" | "));
});

test("Certificate page: the Certificate group says Revoked, and only then", () => {
  const rows = certificateRows({ kept: identity(true), staged: false, free: false });
  assert.deepEqual(rows[0], { label: "Status", detail: "Revoked" });
  assert.ok(!certificateRows({ kept: identity(false), staged: false, free: false }).some((r) => r.detail === "Revoked"));
});
