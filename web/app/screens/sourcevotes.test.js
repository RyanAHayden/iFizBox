// F619: source trust votes: the rules (core/sourcevotes.js), the source page's group, the rows' "96% trust it", the
// Unknown Source question and the one Trust action (screens/sourcevotes.js).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument } from "../nav/fakedom.test-helper.js";
import { votePlace, sharePct, isLow, resultText, votesApi, loadVotes } from "../core/sourcevotes.js";
import { loadTrusted } from "../core/trust.js";
import { voting, resetVotes, voteGroup, labelShare, shareFor, castQuietly } from "./sourcevotes.js";
import { confirmUnknownSource } from "./safety.js";
import { infoGroup } from "./sourcepage.js";
import { el } from "../nav/ui.js";

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const source = { key: "alt:https://cool-ipas.xyz/apps.json", uri: "https://cool-ipas.xyz/apps.json" };

let saved, casts, answer, refuse;
beforeEach(() => {
  saved = globalThis.document;
  globalThis.document = fakeDocument();
  casts = [];
  refuse = null;
  answer = { sources: { "cool-ipas.xyz": [12, 25] } };
  resetVotes();
  voting.enabled = true;
  voting.api = () => ({
    all: async () => structuredClone(answer),
    cast: async (place, trust) => {
      if (refuse) throw new Error(refuse);
      casts.push([place, trust]);
      return { trust: trust ? 13 : 12, total: trust === null ? 25 : 26 };
    },
  });
});
afterEach(() => { globalThis.document = saved; voting.enabled = false; resetVotes(); });

test("votePlace: the trust place, never a private or local address", () => {
  assert.equal(votePlace(source), "cool-ipas.xyz");
  assert.equal(votePlace({ uri: "https://dayanch96.github.io/YTMusicUltimate/apps.json" }), "gh:dayanch96/ytmusicultimate");
  for (const uri of ["http://192.168.1.20:8000/apps.json", "http://10.0.0.5/", "http://127.0.0.1:9000/", "http://localhost:8000/",
    "http://nas.local/repo/", "http://desk.tail12.ts.net/repo", "http://router/repo", "http://100.100.3.4/", "http://[fd00::1]/"]) {
    assert.equal(votePlace({ uri }), null, uri);
  }
});

test("sharePct rounds down, amber under 75, nothing to say under 10 votes", () => {
  assert.equal(sharePct(751, 782), 96);
  assert.equal(sharePct(749, 1000), 74);
  assert.ok(isLow(74) && !isLow(75) && !isLow(null));
  assert.equal(resultText(751, 782), "96% of 782 people trust this source.");
  assert.equal(resultText(undefined, undefined), "Results show once 10 people have voted.");
});

test("votesApi: a server without votes is off; a vote sends the token; taking it back is DELETE", async () => {
  const seen = [];
  const res = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
  const api = votesApi({ base: "https://s", token: async () => "t".repeat(40), fetcher: async (u, init) => { seen.push([u, init]); return res({ trust: null, total: null }); } });
  await api.cast("gh:a/b", true);
  await api.cast("x.com", null);
  assert.equal(seen[0][0], "https://s/votes?source=gh%3Aa%2Fb");
  assert.deepEqual([seen[0][1].method, seen[0][1].body, seen[0][1].headers["X-Review-Token"]], ["POST", '{"trust":true}', "t".repeat(40)]);
  assert.equal(seen[1][1].method, "DELETE");
  const off = votesApi({ fetcher: async () => ({ ok: true, status: 200, json: async () => { throw new Error("html"); } }) });
  assert.deepEqual(await off.all(), { off: true });
  assert.equal(await votesApi({ fetcher: async () => { throw new Error("offline"); } }).all(), null);
});

const rows = (box) => box.querySelectorAll(".cell");
const tap = async (box, i) => {
  rows(box)[i].children[0].listeners.click[0]();
  await new Promise((r) => setTimeout(r, 0));
};

test("the source page's group: one tap votes and trusts, tap again takes it back", async () => {
  const storage = memory();
  let redrawn = 0;
  const box = voteGroup(source, { storage, onChange: () => redrawn++ });
  await box.ready;
  assert.match(box.textContent, /Do You Trust This Source\?/);
  assert.match(box.textContent, /48% of 25 people trust this source\./);
  assert.deepEqual(rows(box).map((li) => li.querySelector(".cell-detail").textContent), ["12", "13"]);
  assert.equal(box.querySelectorAll(".cell-check").length, 0);

  await tap(box, 0);
  assert.deepEqual(casts, [["cool-ipas.xyz", true]]);
  assert.deepEqual(loadTrusted(storage), ["cool-ipas.xyz"], "Trust also marks it Trusted");
  assert.ok(rows(box)[0].querySelector(".cell-check"));
  assert.match(box.textContent, /50% of 26/);
  assert.ok(redrawn > 0);

  await tap(box, 0);
  assert.deepEqual(casts.at(-1), ["cool-ipas.xyz", null]);
  assert.deepEqual(loadTrusted(storage), []);
  assert.equal(box.querySelectorAll(".cell-check").length, 0);

  await tap(box, 1);
  assert.deepEqual(casts.at(-1), ["cool-ipas.xyz", false]);
  assert.ok(rows(box)[1].querySelector(".cell-check"));
});

test("a refused vote is put back and said", async () => {
  const storage = memory();
  const alerts = [];
  refuse = "Too many votes from here. Try again later.";
  const box = voteGroup(source, { storage, alert: async (a) => alerts.push(a) });
  await box.ready;
  await tap(box, 0);
  assert.deepEqual(loadVotes(storage), {});
  assert.deepEqual(loadTrusted(storage), []);
  assert.equal(box.querySelectorAll(".cell-check").length, 0);
  assert.equal(alerts[0].title, "Vote Not Sent");
});

test("no group for a private source or a server without votes; no numbers under 10", async () => {
  assert.equal(voteGroup({ uri: "http://192.168.1.2/apps.json" }), null);
  assert.equal(infoGroup({ uri: "http://192.168.1.2/apps.json" }).querySelector(".source-vote"), null);
  assert.ok(infoGroup(source).querySelector(".source-vote"));
  answer = { sources: {} };
  resetVotes();
  const box = voteGroup(source, { storage: memory() });
  await box.ready;
  assert.match(box.textContent, /Results show once 10 people have voted\./);
  assert.deepEqual(rows(box).map((li) => li.querySelector(".cell-detail").textContent), ["", ""]);
  answer = { off: true };
  resetVotes();
  const parent = el("div");
  const gone = voteGroup(source, { storage: memory() });
  parent.append(gone);
  await gone.ready;
  assert.equal(parent.children.length, 0);
});

test("a row says the share after its trust label, amber under 75%", async () => {
  const li = el("li", "cell");
  const sub = el("span", "cell-subtitle");
  sub.append(el("span", "trust-word", "Unknown"), " · ", document.createTextNode("cool-ipas.xyz"));
  li.append(sub);
  await labelShare(li, source);
  await labelShare(li, source);
  const share = sub.querySelectorAll(".vote-share");
  assert.equal(share.length, 1);
  assert.equal(share[0].textContent, "48% trust it");
  assert.ok(share[0].classList.contains("vote-low"));
  assert.equal(sub.children.at(-1).textContent, "cool-ipas.xyz");
});

test("the Unknown Source question says it; private addresses never", async () => {
  assert.deepEqual(await shareFor(source), { trust: 12, total: 25, pct: 48 });
  let said = "";
  await confirmUnknownSource(source.uri, { alert: async (a) => { said = a.message; return { index: 2 }; } });
  assert.match(said, / 48% of 25 people trust it\.$/);
  await confirmUnknownSource("http://192.168.1.2/apps.json", { alert: async (a) => { said = a.message; return { index: 2 }; } });
  assert.doesNotMatch(said, /people/);
});

test("Trust Source and Stop Trusting are the same vote", async () => {
  const storage = memory();
  await castQuietly(source, null, { storage });
  assert.deepEqual(casts, [], "nothing to take back");
  await castQuietly(source, true, { storage });
  await castQuietly(source, true, { storage });
  await castQuietly(source, null, { storage });
  assert.deepEqual(casts, [["cool-ipas.xyz", true], ["cool-ipas.xyz", null]]);
});
