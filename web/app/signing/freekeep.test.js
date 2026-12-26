// F614: the free Apple ID's sign-in kept in the Keychain: saved, restored, expired, dropped.
import test from "node:test";
import assert from "node:assert/strict";
import { sessionUntil, saveSession, loadSession, dropSession, restoreAtLaunch, restored } from "./freekeep.js";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const DAY = 86_400_000;
const SIGNED = { token: "tok", adsid: "000-1", team: { teamId: "T1", name: "Me", extra: "x" } };

// the shell's freeid.* over one kept string (native/Sources/FreeSession.swift)
function keychain(kept = null) {
  const n = { kept, calls: [], call: async (method, params) => {
    n.calls.push(method);
    if (method === "freeid.keepSession") { n.kept = params.value; return true; }
    if (method === "freeid.session") return n.kept;
    if (method === "freeid.dropSession") { n.kept = null; return true; }
    throw new Error(`unknown method ${method}`);
  } };
  return n;
}

test("Apple's expiry counts seconds or ms; else its duration from now; else none", () => {
  assert.equal(sessionUntil({ expiry: NOW + DAY }, NOW), NOW + DAY);
  assert.equal(sessionUntil({ expiry: (NOW + DAY) / 1000 }, NOW), NOW + DAY);
  assert.equal(sessionUntil({ duration: 3600 }, NOW), NOW + 3_600_000);
  assert.equal(sessionUntil({}, NOW), null);
});

test("saved: token, adsid, team and expiry, never a password", async () => {
  const n = keychain();
  assert.equal(await saveSession(n, { ...SIGNED, password: "hunter2", expiry: NOW + DAY }, NOW), true);
  assert.deepEqual(JSON.parse(n.kept), { token: "tok", adsid: "000-1", team: { teamId: "T1", name: "Me" }, until: NOW + DAY });
  assert.deepEqual((await loadSession(n, NOW + DAY - 1)).team, { teamId: "T1", name: "Me" });
});

test("nothing is kept without a token, a team or the app's bridge", async () => {
  const n = keychain();
  assert.equal(await saveSession(n, { ...SIGNED, token: null }, NOW), false);
  assert.equal(await saveSession(n, { ...SIGNED, team: null }, NOW), false);
  assert.equal(await saveSession(null, SIGNED, NOW), false);
  assert.deepEqual(n.calls, []);
  assert.equal(await loadSession(null), null);
});

test("an expired or broken one is dropped", async () => {
  const n = keychain();
  await saveSession(n, { ...SIGNED, expiry: NOW + DAY }, NOW);
  assert.equal(await loadSession(n, NOW + DAY), null);
  assert.equal(n.kept, null);
  for (const bad of ["{broken", JSON.stringify({ token: "tok" })]) {
    n.kept = bad;
    assert.equal(await loadSession(n, NOW), null);
    assert.equal(n.kept, null);
  }
});

test("dropped; a shell that refuses (the jailbreak app) is left alone", async () => {
  const n = keychain("x");
  await dropSession(n);
  assert.equal(n.kept, null);
  const no = { call: async () => { throw new Error("jailbreak: no"); } };
  await dropSession(no);
  assert.equal(await saveSession(no, SIGNED, NOW), false);
  assert.equal(await loadSession(no, NOW), null);
});

test("launch: a kept sign-in is back as freeSession(); Apple ending it drops it", async () => {
  const page = await import("../screens/free-apple-id.js");
  const n = keychain();
  await saveSession(n, { ...SIGNED, expiry: Date.now() + DAY });
  assert.equal(page.freeSession(), null);
  restoreAtLaunch(n);
  await restored();
  const s = page.freeSession();
  assert.equal(s.teamId, "T1");
  assert.deepEqual([s.portal.token, s.portal.adsid], ["tok", "000-1"]);
  await page.endFreeSession(n);
  assert.equal(page.freeSession(), null);
  assert.equal(n.kept, null);
});

test("Forget Free Apple ID drops the kept sign-in", async () => {
  const { fakeDocument, memStorage } = await import("../fakes.test-helper.js");
  const page = await import("../screens/free-apple-id.js");
  const saved = { document: globalThis.document, localStorage: globalThis.localStorage };
  globalThis.document = fakeDocument();
  globalThis.localStorage = memStorage();
  const n = keychain();
  try {
    await saveSession(n, SIGNED);
    page.saveFreeIdentity({ teamId: "T1", serial: "0A", password: "pw", p12: Uint8Array.of(1) });
    await page.restoreFreeSession({ native: n });
    const draw = () => page.freeRouteBlock({ native: n, page: true, alert: async () => ({ index: 1 }) });
    const tap = (box, label) => box.querySelectorAll("button").find((b) => b.textContent.includes(label)).click();
    await tap(draw(), "Details");
    await tap(draw(), "Forget Free Apple ID"); // drawn again, with Details open
    assert.equal(page.freeSession(), null);
    assert.equal(n.kept, null);
  } finally {
    await new Promise((ok) => setTimeout(ok, 20)); // Details' App IDs group asks Apple (refused here) and then draws
    Object.assign(globalThis, saved);
  }
});

test("launch: nothing kept doesn't load the page; a drop while it reads wins", async () => {
  let loaded = 0;
  await restoreAtLaunch(keychain(), () => { loaded += 1; });
  assert.equal(loaded, 0);
  const page = await import("../screens/free-apple-id.js");
  const n = keychain();
  await saveSession(n, SIGNED);
  const reading = page.restoreFreeSession({ native: n });
  await page.endFreeSession(n);
  assert.equal(await reading, false);
  assert.equal(page.freeSession(), null);
});
