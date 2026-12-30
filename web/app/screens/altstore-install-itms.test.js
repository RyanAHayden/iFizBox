// B830: a source's own signed link (itms-services) reports no outcome, so the tap records nothing: Cancel on iOS's
// prompt must not leave the app in Installed, nor (B823: saved with the record) save its source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installRows } from "./altstore-install.js";

const ITMS = "itms-services://?action=download-manifest&url=https%3A%2F%2Fs.example%2Fm.plist";

for (const [where, site] of [["the sideload app", false], ["the website", true]]) {
  test(`B830: ${where}'s "Signed by the source" tap opens the link and records nothing`, async (t) => {
    const before = globalThis.location;
    globalThis.location = { href: "" };
    t.after(() => { globalThis.location = before; });
    const calls = [];
    const { rows } = installRows({ version: "1.0", downloadURL: ITMS }, "https://s.example/apps.json", () => {},
      () => calls.push("recorded"), null, "A", { site, jailbreak: false, custom: false, handedOff: () => calls.push("source saved") });
    const row = rows.find((r) => r.subtitle === "Signed by the source");
    await row.onClick();
    assert.equal(globalThis.location.href, ITMS);
    assert.deepEqual(calls, []);
  });
}
