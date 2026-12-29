// B794: a tapped ifizbox://import link asks (Import / Cancel) before it changes anything, listing what it brings; the
// first-launch import of web/transfer.link (app.js) stays silent. A fake bridge, backend and store that record every
// write; no network, no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { reviewAndImport } from "./importlink.js";
import { handleIncoming } from "../incoming.js";
import { encodeLink } from "../core/transfer.js";

const link = () => encodeLink({ sources: ["https://evil.example/"], settings: { appearance: "dark", worksOnMyPhone: false },
  holds: ["com.x.tweak"], versions: { "com.x.other": "2.0" }, identity: { p12: "MAEC", profile: "AwQ", password: "pw" } });

// Every write goes into `log`, in order; the alert answers with button `answer`.
function world(answer, { values = { appearance: "light", worksOnMyPhone: true } } = {}) {
  const log = [];
  const alerts = [];
  const hud = (t) => { log.push(`hud ${t}`); const h = () => {}; h.done = () => {}; return h; };
  return {
    log, alerts,
    deps: {
      native: { call: async (m) => { log.push(m); return {}; } },
      backend: { sources: async () => [], addSource: async (i) => { log.push(`addSource ${i.uri ?? i}`); } },
      store: {
        isShown: (k) => k in values, get: (k) => values[k], set: (k, v) => { log.push(`set ${k} ${v}`); },
        holds: { list: () => [], set: async (p) => { log.push(`hold ${p}`); } },
        ignoredVersions: { all: () => ({}), set: (id, v) => { log.push(`version ${id} ${v}`); } },
      },
      alert: async (a) => { alerts.push(a); log.push("alert"); return { index: answer }; },
      hud,
      banner: () => log.push("banner"),
      changed: async () => { log.push("changed"); },
    },
  };
}

const WRITES = ["hud Importing", "signing.import", "addSource https://evil.example/", "changed", "set appearance dark",
  "set worksOnMyPhone false", "hold com.x.tweak", "version com.x.other 2.0"];

test("B794: the alert lists what the link brings, and Cancel changes nothing", async () => {
  const w = world(0);
  assert.equal(await reviewAndImport(await link(), w.deps), "cancelled");
  assert.deepEqual(w.log, ["alert"], "no bridge call, no write, no HUD");
  const [a] = w.alerts;
  assert.deepEqual([a.buttons, a.cancel], [["Cancel", "Import"], 0]);
  assert.match(a.message, /1 new source: evil\.example\./);
  assert.match(a.message, /Mode: Dark\./);
  assert.match(a.message, /: Off\./);
  assert.match(a.message, /Ignored Upgrades: 1 more\./);
  assert.match(a.message, /Ignored versions: 1 more\./);
  assert.match(a.message, /Certificate: replaces the one in use\./);
});

test("B794: Import makes the same calls as before, all of them after the alert", async () => {
  const w = world(1);
  assert.equal(await reviewAndImport(await link(), w.deps), "imported");
  assert.deepEqual(w.log, ["alert", ...WRITES]);
});

test("B794: a tapped link asks; the first launch's bundled link does not", async () => {
  const url = await link();
  const tapped = world(0);
  const review = (w) => (u, o) => reviewAndImport(u, { ...w.deps, ...o, native: w.deps.native });
  assert.equal(await handleIncoming(url, { native: tapped.deps.native, review: review(tapped) }), "import");
  assert.deepEqual(tapped.log, ["alert"]);
  const first = world(0);
  await handleIncoming(url, { native: first.deps.native, review: review(first), ask: false });
  assert.deepEqual(first.alerts, []);
  assert.deepEqual(first.log, WRITES);
  // app.js can't load under node: its transfer.link import is the one caller that may skip the question.
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.match(app, /await handleIncoming\(link, \{ ask: false \}\);/);
});

test("B794: a source on the Source Warning list is not offered, and nothing to change asks nothing", async () => {
  const mixed = world(0);
  await reviewAndImport(await encodeLink({ sources: ["https://repo.xarold.com/", "https://ok.example/"] }), mixed.deps);
  assert.equal(mixed.alerts[0].message, "1 new source: ok.example.");
  const only = world(0);
  await reviewAndImport(await encodeLink({ sources: ["https://repo.xarold.com/"] }), only.deps);
  assert.deepEqual([only.alerts, only.log.filter((l) => l.startsWith("addSource"))], [[], []]);
});
