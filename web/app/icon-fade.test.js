// F566: icon-fade.js's cached / not-cached paths, with a stand-in <img>.
import test from "node:test";
import assert from "node:assert/strict";
import { showIcon, revealIcon, iconSeen, forgetIcons, startMode, showBigIcon } from "./icon-fade.js";

function fakeImg({ complete = false, decode = true } = {}) {
  const set = new Set();
  const img = {
    complete, naturalWidth: complete ? 29 : 0, removed: false, _src: "",
    classList: { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), has: (c) => set.has(c) },
    getAttribute: (k) => (k === "src" ? img._src : null),
    get src() { return img._src; }, set src(v) { img._src = v; },
    remove() { img.removed = true; },
  };
  if (decode) img.decode = () => new Promise((res, rej) => { img.ok = res; img.no = rej; });
  return img;
}

test("not cached: hidden until decode resolves, then fades in", async () => {
  forgetIcons();
  const img = fakeImg();
  let shown = 0;
  showIcon(img, "https://x/a.png", { onShow: () => shown++ });
  assert.equal(img.classList.has("loaded"), false);
  img.ok();
  await new Promise((r) => setImmediate(r));
  assert.ok(img.classList.has("loaded") && img.classList.has("icon-fade"));
  assert.equal(shown, 1);
  assert.ok(iconSeen("https://x/a.png"));
});

test("seen this session: shows at once, no fade", () => {
  forgetIcons();
  const a = fakeImg();
  a.src = "https://x/b.png";
  a.complete = true; a.naturalWidth = 5;
  revealIcon(a);
  const b = fakeImg();
  showIcon(b, "https://x/b.png");
  assert.ok(b.classList.has("loaded"));
  assert.equal(b.classList.has("icon-fade"), false);
});

test("HTTP-cached (complete at once): shows at once", () => {
  forgetIcons();
  const img = fakeImg({ complete: true });
  showIcon(img, "https://x/c.png");
  assert.ok(img.classList.has("loaded"));
  assert.equal(img.classList.has("icon-fade"), false);
});

test("decode failure removes the img (or calls onFail)", async () => {
  forgetIcons();
  const img = fakeImg();
  showIcon(img, "https://x/d.png");
  img.no(new Error("x"));
  await new Promise((r) => setImmediate(r));
  assert.ok(img.removed);
  const e = fakeImg();
  let failed = false;
  showIcon(e, "https://x/e.png", { onFail: () => { failed = true; } });
  e.no(new Error("x"));
  await new Promise((r) => setImmediate(r));
  assert.ok(failed);
});

test("a banner is refused by accept()", async () => {
  forgetIcons();
  const img = fakeImg();
  showIcon(img, "https://x/f.png", { accept: () => false });
  img.ok();
  await new Promise((r) => setImmediate(r));
  assert.ok(img.removed);
  assert.equal(img.classList.has("loaded"), false);
});

test("a recycled img (src changed during decode) is not shown for the old picture", async () => {
  forgetIcons();
  const img = fakeImg();
  showIcon(img, "https://x/g.png");
  img.src = "https://x/h.png";
  img.ok();
  await new Promise((r) => setImmediate(r));
  assert.equal(img.classList.has("loaded"), false);
});

test("B628: a page's big icon starts from the row's picture: instant when seen, fade otherwise", () => {
  forgetIcons();
  assert.equal(startMode("https://x/p.png"), "fade");
  const row = fakeImg({ complete: true });
  showIcon(row, "https://x/p.png");
  assert.equal(startMode("https://x/p.png"), "instant");
  const big = fakeImg();
  showBigIcon(big, "https://x/p.png");
  assert.ok(big.classList.has("loaded"));
  assert.equal(big.classList.has("icon-fade"), false);
  assert.equal(big.decoding, "sync");
  const other = fakeImg();
  showBigIcon(other, "https://x/q.png");
  assert.equal(other.classList.has("loaded"), false);
});

// B635: the row's picture is recorded under the browser's own spelling (currentSrc: host lowercased, spaces and
// non-ASCII percent-encoded), the page asks with the raw URL: the two must still match.
test("a row's picture seen under currentSrc's spelling starts the page's big icon instantly", () => {
  forgetIcons();
  const row = fakeImg({ complete: true });
  row._src = "http://Example.com/my icons/é.png";
  Object.defineProperty(row, "currentSrc", { value: "http://example.com/my%20icons/%C3%A9.png" });
  revealIcon(row);
  assert.equal(startMode("http://Example.com/my icons/é.png"), "instant");
  assert.ok(iconSeen("http://Example.com/my icons/é.png"));
});
