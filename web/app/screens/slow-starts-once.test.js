// B813: Find More's repo page Add, Build IPA with Tweaks and Check Account take one tap at a time: two quick taps
// start once, and a later tap works again. Each test taps the screen's own button, with the shell faked.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, fakePage, tick } from "../nav/fakedom.test-helper.js";

// The shell: every call is logged; `answers[name]` answers it, and `held` names wait until release(name).
const calls = [];
let held = new Map();
const answers = {
  "asc.key.info": { keyId: "K", issuerId: "I" },
  "asc.profiles": {},
  "asc.request": { data: [] },
  "signing.status": { identity: { serial: "01" } },
  "device.udid": { udid: "00008130-000000000000001E" },
  "library.list": { ipas: [] },
};
globalThis.ifizboxNative = {
  mode: "jailbreak",
  call(name, args) {
    calls.push(name);
    if (held.has(name)) return new Promise((r) => held.get(name).push(() => r(answers[name] ?? { index: 0 })));
    return Promise.resolve(answers[name] ?? null);
  },
};
const count = (name) => calls.filter((c) => c === name).length;
const hold = (name) => held.set(name, []);
const release = async (name) => { for (const f of held.get(name).splice(0)) f(); await settle(); };
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

let saved;
beforeEach(() => {
  saved = globalThis.document;
  globalThis.document = fakeDocument();
  globalThis.document.documentElement.setAttribute("data-style", "ios26"); // alerts are the shell's
  calls.length = 0;
  held = new Map();
});
afterEach(() => { globalThis.document = saved; });

const button = (root, label) => root.querySelectorAll("button.cell-inner")
  .find((b) => b.querySelector(".cell-label")?.textContent === label);

test("Find More repo page: two quick taps on Add add the repo once; a failed add frees it", async () => {
  const { getBackend } = await import("../backend.js");
  const { nav, remember } = await import("./findmore.js");
  const added = [];
  getBackend().addSource = (input) => new Promise((_, reject) => added.push({ input, reject }));
  remember({ slug: "procursus", name: "Procursus", uri: "https://apt.procurs.us/", flat: true });
  const add = nav({ tab: "sources", path: ["manage", "find", "procursus"] }, {}).right;
  assert.equal(add.label, "Add");

  add.onClick();
  add.onClick();
  await settle();
  assert.equal(added.length, 1, "two taps, one add");

  added[0].reject(new Error("offline"));
  await settle();
  add.onClick();
  await settle();
  assert.equal(added.length, 2, "a later tap works");
});

test("Build IPA with Tweaks: two quick taps start it once; a later tap works", async () => {
  const { getBackend } = await import("../backend.js");
  const { renderUserApp } = await import("./userapps.js");
  getBackend().userApps = async () => [{ bundleId: "com.x.tube", name: "Tube", version: "2.1", encrypted: true }];
  const body = fakePage();
  await renderUserApp(body, { tab: "installed", path: ["myipas", "userapps", "userapp:com.x.tube"] }, "com.x.tube");
  await settle();
  const build = button(body, "Build IPA with Tweaks");
  hold("ui.alert"); // with no tweak picked it answers with an alert, which stays up

  build.click();
  build.click();
  await settle();
  assert.equal(count("ui.alert"), 1, "two taps, one start");

  await release("ui.alert");
  build.click();
  await settle();
  assert.equal(count("ui.alert"), 2, "a later tap works");
  await release("ui.alert");
});

test("Check Account: two quick taps check once; a later tap works", async () => {
  const { accountGroup } = await import("./devaccount.js");
  const box = accountGroup({ native: globalThis.ifizboxNative });
  await settle();
  const check = button(box, "Check Account");
  calls.length = 0;
  hold("ui.alert"); // the check's answer

  check.click();
  check.click();
  await settle();
  assert.equal(count("device.udid"), 1, "two taps, one check");
  assert.equal(count("ui.alert"), 1, "and one answer");

  await release("ui.alert");
  check.click();
  await settle();
  assert.equal(count("device.udid"), 2, "a later tap works");
  await release("ui.alert");
});
