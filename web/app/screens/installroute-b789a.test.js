// B789a: Installation & Signing's status cell with a revoked certificate: never Ready to Install, on either route.
import { test } from "node:test";
import assert from "node:assert/strict";

import { fakeDocument } from "../fakes.test-helper.js";

globalThis.document = fakeDocument();

const { mainPage, forgetStatus, hudHooks } = await import("./installroute.js");
const { setNavigator } = await import("../nav/go.js");
hudHooks.show = () => () => {};
hudHooks.delay = 0;

const all = (e) => [e, ...e.children.flatMap(all)];
const withClass = (box, c) => all(box).filter((n) => n._cls.has(c));
const store = (route) => { const m = { installRoute: route }; return { get: (k) => m[k], set: (k, v) => { m[k] = v; } }; };
const PAIRED_ON = { paired: "rp", pairOnPhone: true, otherVPN: false, vpn: { available: true, tested: true } };
const bridge = { call: () => Promise.resolve(PAIRED_ON) };
const LINKS = { with: "#w", certificate: "#settings/signing/certificate", apps: "#a", help: "#h" };
const answer = (revoked) => async () => ({ certificate: { text: revoked ? "Revoked" : "300 days left" }, ready: true, revoked });

// first in the file: nothing has read signing.status yet in this run
test("main page, iphone, first visit: no Ready to Install before signing.status answers, whatever answers first", async () => {
  forgetStatus();
  let reply;
  const page = mainPage({ store: store("iphone"), native: bridge, links: LINKS, signing: () => new Promise((r) => { reply = r; }) });
  const done = page.refresh();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(page.status().state, "checking", "idevice.status answered, the certificate not yet");
  reply({ certificate: { text: "Unknown" } }); // a failed read: the route's own answer, never stuck on Checking…
  await done;
  assert.equal(page.status().title, "Ready to Install");
  forgetStatus();
});

for (const route of ["server", "iphone"]) {
  test(`main page, ${route}: revoked says so and opens Certificate; replaced turns back to Ready`, async () => {
    forgetStatus();
    const went = [];
    setNavigator({ go: (to) => went.push(to) });
    let revoked = true;
    const signing = () => answer(revoked)();
    const page = mainPage({ store: store(route), native: bridge, links: LINKS, signing });
    await page.refresh();
    assert.equal(page.status().title, "Certificate Revoked");
    const action = withClass(page.el, "install-action")[0].children[0];
    assert.equal(withClass(action, "cell-label")[0].textContent, "Replace Certificate");
    await Promise.all(action.listeners.click.map((f) => f({})));
    assert.deepEqual(went, [LINKS.certificate]);
    // a page built again shows it at once, before signing.status answers
    const again = mainPage({ store: store(route), native: bridge, links: LINKS, signing: () => new Promise(() => {}) });
    again.refresh();
    assert.notEqual(again.status().title, "Ready to Install");
    revoked = false;
    await page.refresh();
    assert.equal(page.status().title, "Ready to Install");
    setNavigator(null);
    forgetStatus();
  });
}
