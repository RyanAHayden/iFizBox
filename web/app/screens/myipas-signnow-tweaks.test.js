// B755: Sign Now and Save Signed IPA on an IPA's page sign with the tweaks kept for its app (Add to App while the
// page wasn't open), as Install does (B753), not only the ones already saved in the IPA's Sign Options.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render } from "./myipas.js";
import { saveTweaks } from "./tweaks.js";
import { fakeDocument, fakeNative } from "../fakes.test-helper.js";

const DYLIB = new Uint8Array(readFileSync(new URL("../core/fixtures/tweaks/Plain.dylib", import.meta.url)));
const SIGNED = { at: "2026-12-01T00:00:00Z", bundleId: "com.x.kept" };
const settle = () => new Promise((r) => setTimeout(r, 150));

// The fake DOM doesn't parse innerHTML: the HUD's label (nav/hud.js) is put in by hand.
function hudDocument() {
  const doc = fakeDocument();
  const create = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = create(tag);
    if (tag === "div") Object.defineProperty(node, "innerHTML", { configurable: true, get: () => "",
      set(html) {
        if (!html.includes("hud-label")) return;
        for (const name of ["hud-spinner", "hud-check", "hud-label"]) {
          const part = create("span");
          part.className = name;
          node.append(part);
        }
      } });
    return node;
  };
  return doc;
}

// The IPA's page against a fake library that, like the shell's (IPALibrary.setOptions), drops the signed copy when
// the Sign Options saved are not the ones it was signed with. -> tap(label): the row's tap, and the calls after it
async function page(t, entry) {
  const had = { document: globalThis.document, ifizboxNative: globalThis.ifizboxNative };
  globalThis.document = hudDocument();
  const now = structuredClone(entry);
  const native = fakeNative({
    "library.list": () => ({ ipas: [structuredClone(now)], identity: true }),
    "library.options": (p) => { now.options = p; now.signed = null; return structuredClone(now); },
    "library.sign": () => { now.signed = SIGNED; return structuredClone(now); },
    "library.export": () => ({ shared: true }),
  });
  globalThis.ifizboxNative = native;
  t.after(async () => { await settle(); Object.assign(globalThis, had); });
  const body = globalThis.document.createElement("div");
  globalThis.document.body.append(body);
  await render(body, { tab: "installed", path: ["myipas", `ipa:${entry.file}`] });
  return async (label) => {
    const row = body.querySelectorAll(".cell").find((c) => c.querySelector(".cell-label")?.textContent === label);
    assert.ok(row, `no ${label} row`);
    native.calls.length = 0;
    (row.querySelector(".cell-inner") ?? row).click();
    await settle();
    return native.calls.filter((c) => /^library\.(options|sign|export)$/.test(c.method));
  };
}

const ipa = (bundleId, signed = null) => ({ file: "Kept.ipa", name: "Kept", bundleId, version: "1.0", size: 10, signed });
const keep = (id) => saveTweaks(id, [{ name: "Plain.dylib", data: DYLIB }]);

test("B755: Sign Now saves the app's kept tweaks in the IPA's Sign Options, then signs", async (t) => {
  await keep("com.x.signnow");
  const tap = await page(t, ipa("com.x.signnow"));
  const calls = await tap("Sign Now");
  assert.deepEqual(calls.map((c) => c.method), ["library.options", "library.sign"]);
  assert.match(calls[0].params.tweaks.files[0].path, /Plain\.dylib$/);
});

test("B755: Save Signed IPA signs a copy made without a kept tweak again, then saves that one", async (t) => {
  await keep("com.x.save");
  const tap = await page(t, ipa("com.x.save", SIGNED));
  const calls = await tap("Save Signed IPA");
  assert.deepEqual(calls.map((c) => c.method), ["library.options", "library.sign", "library.export"]);
  assert.equal(calls[0].params.tweaks.files.length, 1);
});

test("B755: with no kept tweaks, Sign Now just signs and Save Signed IPA just saves", async (t) => {
  const tap = await page(t, ipa("com.x.none", SIGNED));
  assert.deepEqual((await tap("Save Signed IPA")).map((c) => c.method), ["library.export"]);
  assert.deepEqual((await tap("Sign Now")).map((c) => c.method), ["library.sign"]);
});
