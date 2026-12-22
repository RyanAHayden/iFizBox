import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { LINK_SHORTCUTS, linkShortcutFor, youtubeAppLink, YOUTUBE_RULES, addLinkShortcut } from "./linkshortcuts.js";

const here = new URL(".", import.meta.url);
const plist = (key) => readFileSync(new URL(`../../../tools/shortcuts/${key}.plist`, here), "utf8");
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

test("YouTube only, by its original or installed bundle ID", () => {
  assert.deepEqual(Object.keys(LINK_SHORTCUTS), ["com.google.ios.youtube"]);
  assert.equal(linkShortcutFor("com.google.ios.youtube")?.key, "open-in-youtube");
  assert.equal(linkShortcutFor("com.google.ios.youtube.ABCDE12345", "com.google.ios.youtube")?.key, "open-in-youtube");
  assert.equal(linkShortcutFor(null, undefined, "com.example.app"), null);
  assert.equal(linkShortcutFor("toString"), null);
});

test("every entry has its plist, its bridge entry and a short hint", () => {
  const bridge = readFileSync(new URL("../../../native/sideload/vpn/App/LinkShortcutBridge.swift", here), "utf8");
  const sign = readFileSync(new URL("../../../tools/shortcuts/sign.sh", here), "utf8");
  for (const e of Object.values(LINK_SHORTCUTS)) {
    assert.ok(existsSync(new URL(`../../../tools/shortcuts/${e.key}.plist`, here)), e.key);
    assert.ok(bridge.includes(`"${e.key}": "${e.file}"`), `bridge names ${e.key}`);
    assert.ok(sign.includes(`key=${e.key} name="${e.file}"`), `sign.sh signs ${e.key}`);
    assert.ok(e.footer.split(/[.!?]\s/).length <= 2 && e.footer.length < 120, e.footer);
  }
});

test("the plist's Replace Texts are the rules, in order", () => {
  const src = plist("open-in-youtube");
  const finds = [...src.matchAll(/<key>WFReplaceTextFind<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => unxml(m[1]));
  const puts = [...src.matchAll(/<key>WFReplaceTextReplace<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => unxml(m[1]));
  assert.deepEqual(finds, YOUTUBE_RULES.map(([f]) => f.source.replace(/\\\//g, "/")));
  assert.deepEqual(puts, YOUTUBE_RULES.map(([, p]) => p));
  assert.ok(src.includes("is.workflow.actions.openurl"));
  assert.ok(src.includes("<string>ActionExtension</string>") && src.includes("<string>WFURLContentItem</string>"));
});

test("youtube.com, m.youtube.com, youtu.be and Shorts links open in the app", () => {
  const cases = {
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ": "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s": "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
    "https://m.youtube.com/watch?v=dQw4w9WgXcQ": "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/dQw4w9WgXcQ": "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ&",
    "https://youtu.be/dQw4w9WgXcQ?si=abc&t=10": "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc&t=10",
    "https://www.youtube.com/shorts/aBc_12-xYz0?feature=share": "youtube://www.youtube.com/watch?v=aBc_12-xYz0&feature=share",
    "https://m.youtube.com/shorts/aBc_12-xYz0": "youtube://www.youtube.com/watch?v=aBc_12-xYz0&",
    "HTTPS://WWW.YOUTUBE.COM/@channel": "youtube://www.youtube.com/@channel",
    "https://example.com/watch?v=1": "https://example.com/watch?v=1",
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(youtubeAppLink(from), to, from);
});

test("adding goes to the bridge by key", async () => {
  const calls = [];
  const native = { call: async (m, p) => { calls.push([m, p]); return { opened: true }; } };
  assert.deepEqual(await addLinkShortcut(native, LINK_SHORTCUTS["com.google.ios.youtube"]), { opened: true });
  assert.deepEqual(calls, [["linkshortcut.add", { key: "open-in-youtube" }]]);
});
