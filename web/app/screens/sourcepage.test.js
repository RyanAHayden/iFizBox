// F384: one source page: the Information group (Trust, Website with its hold menu, Updated, Last Release, Canister's
// HTTPS and Signed Releases) and an APT repo's header card (screens/sourcepage.js).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { infoGroup, shortUrl } from "./sourcepage.js";

let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = fakeDocument(); });
afterEach(() => { globalThis.document = saved; });

const DAY = 86400000;
const NOW = Date.UTC(2026, 10, 23);
const apt = { key: "deb:https://apt.example.org/:./", uri: "https://apt.example.org/", updated: NOW - DAY,
  reachedAt: NOW - DAY, releaseDate: NOW - 3 * DAY };
// the Information group's rows: F619's Do You Trust This Source? sits above it (sourcevotes.test.js)
const info = (box) => box.children.filter((c) => !c.classList.contains("source-vote"));
const labels = (box) => info(box).flatMap((g) => g.querySelectorAll(".cell-label").map((n) => n.textContent));
const details = (box) => info(box).flatMap((g) => g.querySelectorAll(".cell-detail").map((n) => n.textContent));

test("one Information group: Trust, Updated, Last Release, each with its row icon", async () => {
  const box = infoGroup(apt, { now: NOW });
  assert.equal(await box.ready, null);
  assert.match(box.textContent, /Information/);
  assert.deepEqual(labels(box), ["Trust", "Updated", "Last Release", "Source URL"]);
  assert.deepEqual(details(box).slice(1), ["Yesterday", "3 days ago"]);
  assert.equal(info(box).flatMap((g) => g.querySelectorAll(".cell-icon.row-icon")).length, 4);
  assert.ok(box.querySelector(".source-info-trust .trust-word, .source-info-trust .trust-pill"), "Trust shows its pill");
  assert.doesNotMatch(box.textContent, /Canister/, "no Canister footer without its facts");
});

test("a source whose last refresh failed says Not Responding in place of Updated", () => {
  const box = infoGroup({ ...apt, error: "timed out" }, { now: NOW });
  assert.deepEqual(labels(box), ["Trust", "Status", "Last Release", "Source URL"]);
  assert.equal(box.querySelectorAll(".find-warn").length, 1);
});

test("Canister's facts add HTTPS and Signed Releases and name Canister in the footer", async () => {
  const box = infoGroup(apt, { now: NOW, canister: Promise.resolve({ https: false, gpg: true }) });
  assert.deepEqual(await box.ready, { https: false, gpg: true });
  assert.deepEqual(labels(box), ["Trust", "Updated", "Last Release", "HTTPS", "Signed Releases", "Source URL"]);
  assert.deepEqual(details(box).slice(3), ["No", "Yes"]);
  assert.equal(box.querySelectorAll(".find-warn").length, 1, "plain http is flagged");
  assert.match(box.textContent, /from Canister \(canister\.me\)/);
});

test("no Canister rows for a repo it doesn't list, a fact it doesn't know, or offline", async () => {
  for (const canister of [Promise.resolve(null), Promise.resolve({ tier: 2 }), Promise.reject(new Error("offline"))]) {
    const box = infoGroup(apt, { now: NOW, canister });
    assert.equal(await box.ready, null);
    assert.deepEqual(labels(box), ["Trust", "Updated", "Last Release", "Source URL"]);
  }
  const half = infoGroup(apt, { now: NOW, canister: Promise.resolve({ https: true, gpg: null }) });
  await half.ready;
  assert.deepEqual(labels(half).slice(3), ["HTTPS", "Source URL"], "an unknown fact is left out");
});

const subtitles = (box) => info(box).flatMap((g) => g.querySelectorAll(".cell-subtitle").map((n) => n.textContent));

test("Website and Source URL come last, whole; a hold on either opens Share and Copy URL", () => {
  const holds = [], shown = [], copied = [];
  const box = infoGroup({ key: "alt:https://x.example/s.json", uri: "https://x.example/s.json" }, {
    now: NOW, website: "https://www.example.org/",
    hold: (root, sel, onHold) => holds.push({ root, sel, onHold }),
    menu: (li, items, opts) => shown.push({ li, items, opts }),
    copy: (t) => copied.push(t) });
  assert.deepEqual(labels(box), ["Trust", "Website", "Source URL"]);
  assert.deepEqual(subtitles(box), ["https://www.example.org/", "https://x.example/s.json"]);
  assert.equal(holds.length, 1);
  assert.equal(holds[0].root, box);
  assert.equal(holds[0].sel, ".url-row");
  const li = box.querySelectorAll(".url-row")[1];
  holds[0].onHold(li, { clientX: 40 });
  assert.equal(shown[0].li, li);
  assert.deepEqual(shown[0].items.map((i) => i.label), ["Share…", "Copy URL"]);
  assert.equal(shown[0].opts.x, 40);
  shown[0].items[1].onClick();
  assert.deepEqual(copied, ["https://x.example/s.json"]);
});

test("Website and Source URL rows name no Canister footer", async () => {
  const box = infoGroup(apt, { now: NOW, website: "https://example.org/", canister: Promise.resolve(null) });
  await box.ready;
  assert.doesNotMatch(box.textContent, /Canister/);
});

test("shortUrl drops the scheme, www and the trailing slash", () => {
  assert.equal(shortUrl("https://www.example.org/"), "example.org");
  assert.equal(shortUrl("http://apt.example.org/repo/"), "apt.example.org/repo");
  assert.equal(shortUrl(null), "");
});
