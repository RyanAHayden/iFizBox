// B257: the sign-ahead run's KeepAlive (signing/queue.js heldLanes): signing.hold {on} as each sign or install starts,
// {on: false} once none has run for the idle time or the run's page closes; the lanes' answers pass through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { heldLanes, prepareOnDevice, prepareParams } from "./queue.js";
import { createAppRun, appRows, rowStatus, runStatus } from "../core/apprun.js";
import { STORAGE_KEY } from "../core/installroute.js";

test("B766: a Re-sign keeps the ID as signed; installs and an app installed under another ID send no Keep choice", () => {
  const keep = (job) => prepareParams(job).keepBundleId;
  assert.equal(keep({ id: "com.a", mode: "resign", library: "a.ipa" }), true);
  assert.equal(keep({ id: "com.a", mode: "resign", url: "https://x/a.ipa" }), true);
  assert.equal(keep({ id: "com.me.only", mode: "resign", library: "a.ipa", tweaksOf: "com.a" }), undefined);
  assert.equal(keep({ id: "com.a", mode: "resign", library: "a.ipa", options: { edits: { keepBundleId: false } } }), false);
  assert.equal(keep({ id: "com.a", mode: "install", url: "https://x/a.ipa" }), undefined);
  assert.equal(keep({ id: "com.a", mode: "install", library: "a.ipa" }), undefined);
});

test("B739: signed in, the wait's words go; the footer names other rows' work before the sign-in wait", async () => {
  const rows = appRows([{ id: "a", name: "Alpha", mode: "install", url: "u" }, { id: "b", name: "Beta", mode: "install", url: "u" }]);
  const say = {};
  const logs = [];
  const run = createAppRun({ rows, ahead: 2, install: async () => ({}), discard: () => {}, onLog: (l) => logs.push(l.text),
    sign: (r, { progress }) => new Promise(() => { say[r.id] = progress; }) });
  run.start();
  for (let i = 0; i < 50 && !say.b; i++) await new Promise((ok) => setTimeout(ok, 0));
  say.a("signIn", 0);
  assert.equal(runStatus(rows), "Downloading Beta (2 of 2)");
  say.b("signIn", 0);
  assert.equal(runStatus(rows), "Waiting for sign-in to install 2 apps");
  say.a(null, 0); // signed in
  assert.equal(rowStatus(rows[0]), "Downloading");
  say.a("downloading", 0, "downloading");
  assert.equal(logs.at(-1), "Downloading Alpha");
  run.cancel();
});

// B739: a free Apple ID with no sign-in: nothing downloads until you sign in, and the run page says it waits for that
test("B739: while Sign In Needed is up the row, the footer and the Log say it waits for the sign-in", async (t) => {
  // B740: a free profile asks for the sign-in only when This iPhone installs (the Signing Server is refused first)
  const had = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true,
    value: { getItem: (k) => (k === STORAGE_KEY ? "iphone" : null), setItem: () => {}, removeItem: () => {} } });
  t.after(() => { if (had) Object.defineProperty(globalThis, "localStorage", had); else delete globalThis.localStorage; });
  const native = { call: async (m) => {
    if (m === "idevice.status") return { paired: true, vpn: { available: true } };
    if (m === "signing.status") return { identity: { profile: { free: true, team: "TEAM123456", appId: "TEAM123456.com.held" } } };
    if (m === "signing.installed") return { apps: [] };
    throw new Error(`not yet: ${m}`);
  } };
  let answer;
  const alert = () => new Promise((ok) => { answer = ok; });
  const rows = appRows([{ id: "com.a", name: "Alpha", mode: "install", url: "u", bundleId: "com.a" }]);
  const logs = [];
  const run = createAppRun({ rows, install: async () => ({}), discard: () => {}, onLog: (l) => logs.push(l.text),
    sign: (r, { signal, progress }) => prepareOnDevice(r.job, { tag: "com.a#1", signal, progress, native, alert }) });
  const over = run.start();
  for (let i = 0; i < 200 && !answer; i++) await new Promise((ok) => setTimeout(ok, 0));
  assert.ok(answer, "the sign-in prompt is up");
  assert.equal(rowStatus(rows[0]), "Waiting for sign-in");
  assert.equal(runStatus(rows), "Waiting for sign-in to install Alpha (1 of 1)");
  assert.deepEqual(logs, ["Waiting for sign-in to install Alpha"]);
  answer({ index: 0 });
  await over;
  assert.equal(rows[0].state, "failed");
  assert.ok(!logs.some((t) => /^Downloading/.test(t)), logs.join("\n"));
});

function clock() {
  const timers = new Map();
  let n = 0;
  return {
    later: (f) => { timers.set(++n, f); return n; },
    clear: (t) => { timers.delete(t); },
    fire() { const fs = [...timers.values()]; timers.clear(); for (const f of fs) f(); },
    get pending() { return timers.size; },
  };
}
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test("heldLanes: held from Confirm; on as each lane starts, off once none runs for the idle time", async () => {
  const c = clock();
  const sent = [];
  let finish = null;
  const lanes = {
    sign: async (r) => `signed ${r}`,
    install: () => new Promise((f) => { finish = f; }),
    local: () => true,
  };
  const h = heldLanes(lanes, { keep: (_n, on) => sent.push(on), later: c.later, clear: c.clear });
  assert.equal(c.pending, 1); // Confirm's hold lets go if nothing starts
  assert.equal(h.local(), true); // other lanes as they are
  assert.equal(await h.sign("a"), "signed a");
  assert.deepEqual(sent, [true]);
  await settle();
  const inst = h.install("a");
  assert.equal(c.pending, 0); // a lane running: no let-go pending
  assert.deepEqual(sent, [true, true]); // each start renews the shell's limit
  c.fire(); // nothing pending to fire
  assert.deepEqual(sent, [true, true]);
  finish({ installed: true });
  assert.deepEqual(await inst, { installed: true });
  await settle();
  assert.equal(c.pending, 1);
  c.fire();
  assert.deepEqual(sent, [true, true, false]);
  h.release(); // already off: nothing more sent
  assert.deepEqual(sent, [true, true, false]);
});

test("heldLanes: a failed lane still counts down; release lets go at once; nothing started lets go after the idle time", async () => {
  const c = clock();
  const sent = [];
  const h = heldLanes({ sign: async () => { throw new Error("no"); } }, { keep: (_n, on) => sent.push(on), later: c.later, clear: c.clear });
  await assert.rejects(h.sign("a"), /no/);
  await settle();
  assert.equal(c.pending, 1);
  h.release();
  assert.deepEqual(sent, [true, false]);
  assert.equal(c.pending, 0);

  const c2 = clock();
  const sent2 = [];
  heldLanes({}, { keep: (_n, on) => sent2.push(on), later: c2.later, clear: c2.clear });
  c2.fire();
  assert.deepEqual(sent2, [false]); // Confirm's {on} let go: no lane ever ran
});
