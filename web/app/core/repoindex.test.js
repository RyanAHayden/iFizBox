// F648e: a repo's own Packages index as Canister-style rows (core/repoindex.js). Made-up packages only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { indexRows } from "./repoindex.js";
import { outsideTweakCheck } from "../screens/tweaks.js";

const repo = { name: "Made Up", slug: "made-up", uri: "https://made-up.example/", dist: "./", components: [], flat: true, key: "deb:https://made-up.example/:./" };
const stanza = (fields) => Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n");
const text = (...list) => list.map(stanza).join("\n\n") + "\n";
const base = { Architecture: "iphoneos-arm64", Section: "Tweaks" };

test("the newest version of each package, by name, with what the list rows need", () => {
  const rows = indexRows([{ text: text(
    { Package: "com.x.b", Name: "Bee", Version: "1.0", ...base },
    { Package: "com.x.b", Name: "Bee", Version: "1.10", ...base, Description: "newer" },
    { Package: "com.x.b", Name: "Bee", Version: "1.9", ...base },
    { Package: "com.x.a", Name: "ant", Version: "2", ...base, Tag: "cydia::commercial" },
  ) }], repo);
  assert.deepEqual(rows.map((r) => [r.id, r.version]), [["com.x.a", "2"], ["com.x.b", "1.10"]]);
  assert.equal(rows[1].description, "newer");
  assert.equal(rows[0].paid, true);
  assert.equal(rows[1].paid, false);
  assert.equal(rows[0].repo.uri, repo.uri);
});

test("a bzip2 index is unpacked, and several files (one an architecture) are merged", () => {
  // "Package: com.x.bz / Name: Zed / Version: 2.0", bzip2-compressed
  const bytes = Uint8Array.from(atob("QlpoOTFBWSZTWRYq0msAAA7fgAAQQANVECQBTRA+697QIABQwyMCaYEyGJowGpoT0mmnqTR6hk0zRqe1R/K+4lIMfgvGMkdQbMLJguIp9cn6nKv0RzgAlDXayU8U4y6n2iM0qYhZ7WgOsy6cHCqnefeLcLzQsbaL/F3JFOFCQFirSaw="), (c) => c.charCodeAt(0));
  const rows = indexRows([{ bytes: bytes.buffer }, { text: text({ Package: "com.x.a", Name: "Ant", Version: "1", ...base }) }], repo);
  assert.deepEqual(rows.map((r) => r.name), ["Ant", "Zed"]);
});

test("B824: a row needing a package Lite can't bundle is not in the tweaks list", async () => {
  const tweak = (id, extra) => ({ Package: id, Name: id, Version: "1", ...base, Description: "Tweak for YouTube", ...extra });
  const rows = indexRows([{ text: text(
    tweak("com.x.hook", { Depends: "mobilesubstrate (>= 0.9), preferenceloader, firmware (>= 14.0)" }),
    tweak("com.x.none", {}),
    tweak("com.x.fid", { Depends: "mobilesubstrate, com.saurik.iphone.fid" }),
    tweak("com.x.pre", { "Pre-Depends": "com.saurik.iphone.fid" }),
    tweak("com.x.long", { Depends: `${"firmware (>= 14.0), ".repeat(40)}com.saurik.iphone.fid` }),
  ) }], repo);
  const check = await outsideTweakCheck(rows, { file: { read: async () => null }, apps: async () => [] });
  assert.deepEqual(rows.filter((r) => check(r).ok).map((r) => r.id), ["com.x.hook", "com.x.none"]);
});
