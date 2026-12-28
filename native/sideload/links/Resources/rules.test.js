// F600a: rules.js, the page URL -> app link table (run by ../test_links.py).
import { test } from "node:test";
import assert from "node:assert/strict";
import "./rules.js";

const to = globalThis.ifizboxLinkTarget;
const map = { apps: {
  "com.google.ios.youtube": { domains: ["www.youtube.com", "m.youtube.com", "youtube.com", "youtu.be"], schemes: ["youtube", "vnd.youtube"] },
  "com.atebits.Tweetie2": { domains: ["x.com", "twitter.com", "mobile.twitter.com"], schemes: ["twitter", "com.googleusercontent.apps.1"] },
  "com.burbn.instagram": { domains: ["*.instagram.com"], schemes: ["fb124024574287414", "instagram"] },
  "com.reddit.Reddit": { domains: ["www.reddit.com", "reddit.com"], schemes: ["reddit"] },
  "com.spotify.client": { domains: ["open.spotify.com"], schemes: ["spotify"] },
  "com.zhiliaoapp.musically": { domains: ["www.tiktok.com"], schemes: ["snssdk1233", "tiktok"] },
  "dev.example.app": { domains: ["*.example.com"], schemes: ["com.example.auth", "example"] },
  "dev.noscheme": { domains: ["noscheme.dev"], schemes: ["dev.noscheme.callback"] },
} };

test("YouTube: videos by ID, from every host", () => {
  for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share",
    "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"]) {
    assert.equal(to(u, map), "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ", u);
  }
  assert.equal(to("https://youtu.be/dQw4w9WgXcQ?t=42", map), "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42");
  assert.equal(to("https://www.youtube.com/@channel", map), "youtube://www.youtube.com/@channel");
});

// B717: tried on the 15 Pro (Facebook 591): only marketplace_product_details and profile/<id> open the page;
// facewebmodal, marketplace/item and every post form leave the app on a feed or where it was.
const fb = { apps: { "com.facebook.Facebook": { domains: ["*.facebook.com", "fb.com", "*.fb.com"], schemes: ["fbapi", "fb", "facebook"] } } };
const item = "fb://marketplace_product_details?id=1045570328187730";

test("Facebook: a Marketplace item and a profile.php page open by their ID", () => {
  assert.equal(to("https://www.facebook.com/marketplace/item/1045570328187730/", fb), item);
  assert.equal(to("https://m.facebook.com/marketplace/item/1045570328187730?ref=share", fb), item);
  assert.equal(to("https://www.facebook.com/profile.php?id=100044561550831", fb), "fb://profile/100044561550831");
  assert.equal(to("https://www.facebook.com/", fb), "fb://");
});

test("Facebook: a share or name link opens what the page's own app link names", () => {
  const via = (u, appLink) => globalThis.ifizboxLinkMatch(u, fb, appLink)?.target ?? null;
  assert.equal(via("https://m.facebook.com/share/1Jo2pBzFVg/", "fb://marketplace_product_details/?id=1045570328187730"), item);
  assert.equal(via("https://m.facebook.com/NASA/", "fb://profile/100044561550831"), "fb://profile/100044561550831");
  assert.equal(via("https://m.facebook.com/x/", "fb://somethingelse/1"), null);
  // the page's own meta, when content.js runs
  globalThis.document = { querySelector: () => ({ content: "fb://profile/4" }) };
  try { assert.equal(to("https://www.facebook.com/zuck", fb), "fb://profile/4"); } finally { delete globalThis.document; }
});

test("Facebook: a page no link form opens (a post, a group) is left in Safari", () => {
  for (const u of ["https://m.facebook.com/story.php?story_fbid=1&id=2", "https://www.facebook.com/NASA/posts/1711555837006452/",
    "https://facebook.com/groups/abc/posts/99", "https://fb.com/zuck"]) {
    assert.equal(to(u, fb), null, u);
  }
});

// B714: on the 15 Pro, instagram://media?id= opens the post, but instagram://www.instagram.com/share/<token> opens
// the home feed. Share links ("Copy link") and /<user>/p/<code>/ links must not take the generic form.
test("Instagram: user-prefixed post paths open the post, share links are left to their redirect", () => {
  assert.equal(to("https://www.instagram.com/natgeo/p/CuE2WNQs6vH/", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/natgeo/reel/CuE2WNQs6vH/", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/share/NfSqYdQ08", map), null);
  assert.equal(to("https://www.instagram.com/share/reel/BAhtMmoC9", map), null);
  assert.equal(to("https://www.instagram.com/p/DhGY8GfyNUc/?fqnt=x", map), "instagram://media?id=4055038197754287388");
});

// B719: a reel link with Instagram's tracking query opens the post by media ID (checked on the 15 Pro: the ID opens a public reel natively).
test("Instagram: reel link with a tracking query and a code holding - and _", () => {
  assert.equal(to("https://www.instagram.com/reel/CuE2WNQs6vH/?lqvp=abc%3D&igsh=x", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/reel/DhGY8GfyNUc/?lqvp=abc", map), "instagram://media?id=4055038197754287388");
  assert.equal(to("https://www.instagram.com/reel/A-_AAAAAAAA/", map), "instagram://media?id=" + (62n * 64n ** 9n + 63n * 64n ** 8n).toString());
});

test("X, Instagram, Reddit, Spotify, TikTok", () => {
  assert.equal(to("https://x.com/jack/status/20", map), "twitter://status?id=20");
  assert.equal(to("https://twitter.com/jack", map), "twitter://user?screen_name=jack");
  assert.equal(to("https://x.com/home", map), "twitter://");
  assert.equal(to("https://www.instagram.com/natgeo/", map), "instagram://user?username=natgeo");
  assert.equal(to("https://www.instagram.com/p/CuE2WNQs6vH/", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/reel/CuE2WNQs6vH/?igsh=x", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/tv/CuE2WNQs6vH", map), "instagram://media?id=3135870261135649735");
  assert.equal(to("https://www.instagram.com/explore/tags/cats/", map), "instagram://www.instagram.com/explore/tags/cats/");
  assert.equal(to("https://www.reddit.com/r/jailbreak/comments/x/y/", map), "reddit:///r/jailbreak/comments/x/y/");
  assert.equal(to("https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=1", map), "spotify:track:4uLU6hMCjMI75M1A2tKUQC");
  assert.equal(to("https://www.tiktok.com/@a/video/7212345678901234567", map), "snssdk1233://aweme/detail/7212345678901234567");
  assert.equal(to("https://www.tiktok.com/@a", map), "tiktok://www.tiktok.com/@a");
});

test("any other app: scheme://host/path?query, its front page scheme:// alone", () => {
  assert.equal(to("https://shop.example.com/item/9?c=1", map), "example://shop.example.com/item/9?c=1");
  assert.equal(to("https://example.com/", map), "example://");
});

test("left alone: hosts no app claims, apps without a usable scheme, other protocols", () => {
  assert.equal(to("https://www.google.com/search?q=x", map), null);
  assert.equal(to("https://notyoutube.com/watch?v=dQw4w9WgXcQ", map), null);
  assert.equal(to("https://noscheme.dev/a", map), null);
  assert.equal(to("ftp://youtube.com/x", map), null);
  assert.equal(to("https://www.youtube.com/watch?v=1", { apps: {} }), null);
  assert.equal(to("not a url", map), null);
  assert.equal(to("https://youtu.be/x", null), null);
});

// B696: the Open banner (banner.js)
import "./banner.js";
const plan = globalThis.ifizboxBanner.plan;

test("banner: shown on a mapped page the automatic open skipped, with the same target", () => {
  const p = plan("https://www.youtube.com/watch?v=dQw4w9WgXcQ", map, { skipped: true });
  assert.equal(p.target, "youtube://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(p.id, "com.google.ios.youtube");
  assert.equal(p.name, "youtube.com");
  assert.equal(p.icon, null);
});

test("banner: the app's own name and icon when the map has them; unsafe icons dropped", () => {
  const m = { apps: { a: { domains: ["a.dev"], schemes: ["aa"], name: "A App", icon: "data:image/png;base64,AA" } } };
  const p = plan("https://a.dev/x", m, { skipped: true });
  assert.equal(p.name, "A App");
  assert.equal(p.icon, "data:image/png;base64,AA");
  m.apps.a.icon = "javascript:alert(1)";
  assert.equal(plan("https://a.dev/x", m, { skipped: true }).icon, null);
});

test("banner: not when the open ran, was closed, or the page is not mapped", () => {
  assert.equal(plan("https://www.youtube.com/", map, { skipped: false }), null);
  assert.equal(plan("https://www.youtube.com/", map, {}), null);
  assert.equal(plan("https://www.youtube.com/", map, { skipped: true, closed: true }), null);
  assert.equal(plan("https://www.google.com/", map, { skipped: true }), null);
  assert.equal(plan("https://noscheme.dev/a", map, { skipped: true }), null);
});

// B707: with no icon the banner draws none (no grey square); a picture the page refuses is taken out again.
function fakeDoc() {
  const mk = (tag) => { const e = { tag, className: "", style: {}, children: [], listeners: {}, attrs: {},
    append(...c) { this.children.push(...c); }, setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(t, f) { this.listeners[t] = f; }, remove() {}, getBoundingClientRect() { return { height: 0 }; },
    attachShadow() { const s = mk("shadow"); this.shadow = s; return s; } }; return e; };
  const doc = mk("doc"); doc.documentElement = mk("html"); doc.documentElement.insertBefore = () => {};
  doc.body = mk("body"); doc.querySelectorAll = () => [];
  doc.createElement = (t) => { const e = mk(t); if (t === "ifizbox-open-banner") doc.lastHost = e; return e; };
  return doc;
}
const find = (e, cls) => e.className === cls ? e : (e.children || []).map((c) => find(c, cls)).find(Boolean);

test("banner: no icon element without an icon; an icon the page refuses is removed", () => {
  const show = globalThis.ifizboxBanner.show;
  const d1 = fakeDoc();
  show(d1, { name: "A", icon: null, target: "a://" }, () => {});
  assert.equal(find(find0(d1), "icon"), undefined);
  const d2 = fakeDoc();
  show(d2, { name: "A", icon: "data:image/png;base64,AA", target: "a://" }, () => {});
  const ic = find(find0(d2), "icon");
  assert.ok(ic);
  let removed = false; ic.remove = () => { removed = true; };
  ic.listeners.error();
  assert.ok(removed);
});
function find0(doc) { return doc.lastHost.shadow; }

// B720: RyukGram (an Instagram tweak IPA, same bundle ID and the schemes of its Info.plist, instagram-reels among them)
// gets the same reel link: instagram://media?id= opened a public reel in it on the 15 Pro, from a Safari reel link and
// from a /share/ link (which Instagram turns into a /reel/ page, opened the same way).
test("Instagram: RyukGram's own scheme list opens a reel by media ID", () => {
  const ryuk = { apps: { "com.burbn.instagram": { domains: ["instagram.com", "www.instagram.com"],
    schemes: ["instagram-secure-share", "instagram-reels", "instagram-notes-sharing", "instagram-stories", "fb124024574287414production", "instagram", "instagram-auth", "instagram-capture"] } } };
  assert.equal(to("https://www.instagram.com/reel/DhGY8GfyNUc/?lqvp=abc", ryuk), "instagram://media?id=4055038197754287388");
  assert.equal(to("https://www.instagram.com/share/reel/BAhtMmoC9", ryuk), null);
});
