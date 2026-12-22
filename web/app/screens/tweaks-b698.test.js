// B698: Add Tweaks in the sideload build, with the shipped index file and the real PassText, GesturesXV and Dune verdicts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadTweakIndex, appTweakRows } from "./tweaks.js";
import { parseIndexFile, FILE_NAME } from "../core/tweakindexfile.js";

const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

test("shipped index: PassText, GesturesXV and Dune are not listed under Any App", async () => {
  const text = readFileSync(new URL("../" + FILE_NAME, import.meta.url), "utf8");
  const file = parseIndexFile(text);
  const havoc = { key: "h", uri: "https://havoc.app/", dist: "./", components: [] };
  const skitty = { key: "s", uri: "https://skitty.xyz/repo/", dist: "./", components: [] };
  await loadTweakIndex([havoc, skitty], { file: { read: async () => file } });
  const rows = [
    { id: "com.hitori.passtext", name: "PassText", version: "1.0.1", key: "h" },
    { id: "com.nahtedetihw.gesturesxv", name: "GesturesXV", version: "1.6", key: "h" },
    { id: "com.skitty.dune", name: "Dune", version: "1.2.1", key: "s" },
  ];
  const r = await appTweakRows("com.google.ios.youtube", { rows: async () => rows, index: null, storage: storage() });
  assert.deepEqual(r.any.map((x) => x.id), []);
  assert.deepEqual(r.made.map((x) => x.id), []);
});
