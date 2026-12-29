// F645: the lists as data: the bundled file, a fetched one, the kept copy, a bad one, offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLists, parseLists, listsUrl, readLists, RECOMMENDED, DIRECTORY, CURATED, CHECKED, FILE_MAX, REFRESH_MS, RETRY_MS, LISTS_PATH } from "./livelists.js";
import { DOMAIN, NAME } from "../brand.js";

const BUNDLED = readFileSync(new URL("../lists.json", import.meta.url), "utf8");
const src = (name, url, more = {}) => ({ kind: "source", name, url, why: `${name}: something worth having.`, ...more });
const file = (updated, names, more = {}) => JSON.stringify({ v: 1, updated, recommended: names.map((n) => src(n, `https://${n.toLowerCase()}.example/`)), directory: [], ...more });
const NOW = Date.parse("2027-01-10T12:00:00Z");
const names = (f) => f.recommended.map((r) => r.name);

function setup({ bundled = file("2027-01-01", ["Own"]), answer = null, kept = null, enabled = () => true } = {}) {
  const state = { now: NOW, asked: 0, kept, answer };
  const lists = createLists({
    bundled: async () => bundled,
    store: { get: () => state.kept, put: (v) => { state.kept = v; } },
    get: async () => {
      state.asked++;
      if (state.answer === null) throw new Error("offline");
      return new Response(state.answer);
    },
    enabled,
    now: () => state.now,
  });
  return { lists, state };
}
const settle = () => new Promise((r) => setTimeout(r, 10));

test("the bundled file is good whole: every entry kept, and there on import under node", () => {
  const raw = JSON.parse(BUNDLED);
  const f = parseLists(BUNDLED, { now: Date.now() });
  assert.equal(f.recommended.length, raw.recommended.length);
  assert.equal(f.directory.length, raw.directory.length);
  assert.equal(f.curated.length, raw.curated.length);
  assert.deepEqual(CURATED, f.curated);
  assert.deepEqual(RECOMMENDED, f.recommended);
  assert.deepEqual(DIRECTORY, f.directory);
  assert.match(CHECKED, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(f.recommended.some((r) => r.why.includes(NAME)) && !f.recommended.some((r) => r.why.includes("{name}")));
});

test("offline: the bundled list, without waiting for the network", async () => {
  const { lists } = setup();
  assert.deepEqual(names(await lists.read()), ["Own"]);
  await settle();
  assert.deepEqual(names(await lists.read()), ["Own"]);
});

test("a fetch that never answers holds nothing up", async () => {
  const lists = createLists({ bundled: async () => file("2027-01-01", ["Own"]), store: { get: () => null, put() {} }, get: () => new Promise(() => {}), now: () => NOW });
  assert.deepEqual(names(await lists.read()), ["Own"]);
});

test("a newer fetched list is used, told and kept; the next launch has it offline", async () => {
  const { lists, state } = setup({ answer: file("2027-01-05", ["Own", "New"]) });
  const told = [];
  lists.onChange((f) => told.push(names(f)));
  assert.equal(await lists.refresh(), true);
  assert.deepEqual(names(await lists.read()), ["Own", "New"]);
  assert.deepEqual(told, [["Own"], ["Own", "New"]]);
  const next = setup({ kept: state.kept });
  assert.deepEqual(names(await next.lists.read()), ["Own", "New"]);
});

test("a change on the same date is taken, so a forgotten `updated` still reaches people", async () => {
  const { lists } = setup({ answer: file("2027-01-01", ["Own", "New"]) });
  assert.equal(await lists.refresh(), true);
  assert.deepEqual(names(await lists.read()), ["Own", "New"]);
});

test("the Worker's deployed copy is taken only when it is dated later", async () => {
  for (const [updated, taken] of [["2027-01-01", false], ["2027-01-05", true]]) {
    const lists = createLists({
      bundled: async () => file("2027-01-01", ["Own"]), store: { get: () => null, put() {} }, now: () => NOW,
      get: async () => new Response(file(updated, ["Deployed"]), { headers: { "X-Deployed-Copy": "1" } }),
    });
    assert.equal(await lists.refresh(), taken, updated);
    assert.deepEqual(names(await lists.read()), [taken ? "Deployed" : "Own"], updated);
  }
});

test("an app update's newer bundled list beats an older kept one", async () => {
  const { lists } = setup({ bundled: file("2027-01-08", ["Fresh"]), kept: { text: file("2027-01-05", ["Old"]), asked: NOW } });
  assert.deepEqual(names(await lists.read()), ["Fresh"]);
});

test("a bad, empty, older, future or oversized file is ignored", async () => {
  const bad = ["", "not json", "[]", "{}", file("2027-01-05", []), file("2026-12-01", ["Older"]), file("2030-01-01", ["Future"]),
    file("2027-01-05", ["Big"], { pad: "x".repeat(FILE_MAX) }), file("2027-01-05", ["V"], { v: 2 }), "<!doctype html>"];
  for (const answer of bad) {
    const { lists, state } = setup({ answer });
    assert.equal(await lists.refresh(), false, answer.slice(0, 60));
    assert.deepEqual(names(await lists.read()), ["Own"], answer.slice(0, 60));
    assert.ok(!state.kept || names(parseLists(state.kept.text))[0] === "Own");
  }
  const { lists } = setup({ kept: { text: "{", asked: NOW } });
  assert.deepEqual(names(await lists.read()), ["Own"]);
});

test("a piracy-listed or unusable entry is dropped, unknown fields ignored", () => {
  const f = parseLists(JSON.stringify({
    v: 1, updated: "2027-01-05", later: { a: 1 },
    recommended: [src("Good", "https://good.example/", { shiny: true, own: true, for: ["dopamine", 3] }), src("Bad", "https://repo.hackyouriphone.org/"),
      src("Plain", "http://plain.example/"), src("Other", "https://other.example/", { kind: "game" }), null, "x", { kind: "source" }],
    directory: [src("Pirate", "https://repo.hackyouriphone.org/two/"), src("Fine", "https://fine.example/a.json")],
  }));
  assert.deepEqual(f.recommended, [{ kind: "source", name: "Good", url: "https://good.example/", why: "Good: something worth having.", own: true, for: ["dopamine"] }]);
  assert.deepEqual(f.directory.map((r) => r.name), ["Fine"]);
});

test("asked at most every 6 hours, across launches; sooner again only after a failure", async () => {
  const { lists, state } = setup({ answer: file("2027-01-05", ["New"]) });
  await lists.refresh();
  state.now += REFRESH_MS - 1;
  await lists.refresh();
  const next = setup({ kept: state.kept, answer: file("2027-01-06", ["Newer"]) });
  next.state.now = state.now;
  await next.lists.refresh();
  assert.equal(state.asked, 1);
  assert.equal(next.state.asked, 0);
  next.state.now += 1;
  assert.equal(await next.lists.refresh(), true);

  const down = setup();
  await down.lists.refresh();
  await down.lists.refresh();
  assert.equal(down.state.asked, 1);
  down.state.now += RETRY_MS;
  await down.lists.refresh();
  assert.equal(down.state.asked, 2);
});

test("a website asks its own server, the app brand.js DOMAIN; node asks nobody", async () => {
  assert.equal(listsUrl({ protocol: "http:", href: "http://box.local:8080/#/sources" }), `http://box.local:8080${LISTS_PATH}`);
  assert.equal(listsUrl({ protocol: "app:", href: "app://web/index.html" }), `https://${DOMAIN}${LISTS_PATH}`);
  const real = globalThis.fetch;
  globalThis.fetch = () => assert.fail("fetched");
  try { await readLists(); await settle(); } finally { globalThis.fetch = real; }
});

test("curated: fetched, kept, bundled, and a file without a good one keeps the bundled file's", async () => {
  const cur = (updated, ...list) => file(updated, ["Own"], { curated: list });
  const bundled = cur("2027-01-01", src("Shipped", "https://shipped.example/"));
  const fresh = cur("2027-01-05", src("Live", "https://live.example/", { shiny: true }), src("Bad", "https://repo.hackyouriphone.org/"), { kind: "source" });
  const curated = async (lists) => (await lists.read()).curated.map((r) => r.name);

  const { lists, state } = setup({ bundled, answer: fresh });
  assert.deepEqual(await curated(setup({ bundled }).lists), ["Shipped"]);
  await lists.refresh();
  assert.deepEqual(await curated(lists), ["Live"]);
  assert.deepEqual(await curated(setup({ bundled, kept: state.kept }).lists), ["Live"]);

  // no list, not a list, nothing good in it: fetched or kept, from before this field or broken
  for (const curatedField of [undefined, "x", [], [null, { kind: "source" }]]) {
    const answer = file("2027-01-05", ["New"], { curated: curatedField });
    const one = setup({ bundled, answer });
    await one.lists.refresh();
    assert.deepEqual(names(await one.lists.read()), ["New"], answer);
    assert.deepEqual(await curated(one.lists), ["Shipped"], answer);
    assert.deepEqual(await curated(setup({ bundled, kept: { text: answer, asked: NOW } }).lists), ["Shipped"], answer);
  }
  assert.deepEqual(await curated(setup({ bundled, answer: "not json" }).lists), ["Shipped"]);
});
