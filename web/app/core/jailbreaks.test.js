// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseJailbreaks, supportFor } from "./jailbreaks.js";
import { createLists } from "./livelists.js";

const BUNDLED = readFileSync(new URL("../lists.json", import.meta.url), "utf8");
const raw = JSON.parse(BUNDLED).jailbreaks;
const J = parseJailbreaks(raw);
const tools = (machine, ios) => supportFor({ machine, ios }, J)?.tools;

test("which jailbreak covers which model and iOS", () => {
  for (const [machine, ios, want] of [
    ["iPhone9,3", "15.8.8", ["Dopamine", "palera1n"]], ["iPad7,11", "18.7.2", ["palera1n"]],
    ["iPhone11,8", "18.7.1", ["Dopamine"]], ["iPhone11,8", "18.7.2", []],
    ["iPhone12,1", "26.0", ["Dopamine"]], ["iPhone12,8", "26.0.1", ["Dopamine"]], ["iPhone12,1", "26.1", []],
    ["iPhone13,2", "17.3.1", ["Dopamine"]], ["iPhone16,1", "17.4", []], ["iPhone17,1", "26.0", []], ["iPhone99,1", "30.0", []],
  ]) assert.deepEqual(tools(machine, ios), want, `${machine} ${ios}`);
  assert.equal(supportFor({ machine: "iPhone17,1", ios: "26.0" }, J).name, "iPhone 16 Pro");
  for (const d of [{}, { machine: "x86_64", ios: "26.0" }, { machine: "iPhone17,1", ios: "" }]) assert.equal(supportFor(d, J), null);
});

test("a bad entry refuses the whole block", () => {
  for (const bad of [null, {}, { tools: [] }, { tools: [{ ...raw.tools[0], url: "javascript:alert(1)" }] },
    { tools: [raw.tools[0], { ...raw.tools[1], devices: [{ models: ["iPhone10"], ios: [["17.0", "16.0"]] }] }] }]) assert.equal(parseJailbreaks(bad), null);
});

test("a newer file replaces the jailbreaks; one without them, or with bad ones, keeps the app's own", async () => {
  const after = async (jailbreaks) => {
    const l = createLists({ bundled: async () => BUNDLED, store: { get: () => null, put() {} }, now: () => Date.parse("2027-01-10"),
      get: async () => new Response(JSON.stringify({ ...JSON.parse(BUNDLED), updated: "2027-01-09", jailbreaks })) });
    await l.refresh();
    return (await l.read()).jailbreaks.tools.map((t) => t.name);
  };
  assert.deepEqual(await after({ tools: [{ ...raw.tools[0], name: "New" }] }), ["New"]);
  assert.deepEqual(await after(undefined), ["Dopamine", "palera1n"]);
  assert.deepEqual(await after({ tools: "x" }), ["Dopamine", "palera1n"]);
});
