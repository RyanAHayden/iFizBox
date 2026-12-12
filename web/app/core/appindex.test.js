import { test } from "node:test";
import assert from "node:assert/strict";
import { iconKey, keptIconUrl } from "./appindex.js";

test("icon key: 16 hex digits, stable, per URL", () => {
  const k = iconKey("https://example.com/icon.png");
  assert.match(k, /^[0-9a-f]{16}$/);
  assert.equal(k, iconKey("https://example.com/icon.png"));
  assert.notEqual(k, iconKey("https://example.com/icon2.png"));
  // the same vectors as IconCache.key in Swift
  assert.equal(iconKey(""), "811c9dc59f37782a");
  assert.equal(iconKey("http://a/b.png"), "6d80acb2f6051019");
});

test("kept icon URL goes through the app scheme", () => {
  assert.equal(keptIconUrl("http://a/b.png"), `ifizbox://app/icon/${iconKey("http://a/b.png")}`);
});
