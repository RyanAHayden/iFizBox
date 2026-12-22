// F601: the app log (core/applog.js): the ring, its lines, the hooks and the shared file.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  createRing, splitEntries, redact, fetchLine, sourceLine, bridgeLine, errorText, log, text, reset, save,
  timedNet, timedFetch, timedSource, wrapBridge, mergeLogs, allLogsText, fileName, SLOW_MS, CAP, LINE_CAP,
} from "./applog.js";
import { refreshSource } from "./sources.js";
import { issueBody } from "./report-issue.js";
import { NAME } from "../brand.js";

const T0 = Date.parse("2026-12-21T10:00:00.000Z");
let now = T0;
beforeEach(() => { now = T0; return reset({ now: () => now }); });
const lines = () => splitEntries(text());

test("the ring keeps the newest entries under its cap, oldest dropped first", () => {
  const r = createRing(100);
  for (let i = 0; i < 50; i++) r.push(`line ${String(i).padStart(2, "0")}`); // 7 chars + "\n" each
  assert.ok(r.size <= 100);
  const kept = r.text().split("\n");
  assert.equal(kept.at(-1), "line 49");
  assert.equal(kept.length, 12);
  assert.equal(kept[0], "line 38");
  // a huge entry is cut, so one error can't push out everything else
  const big = createRing(CAP);
  big.push("x".repeat(LINE_CAP * 3));
  assert.ok(big.size < LINE_CAP + 10);
});

test("lines kept from an earlier launch go before the new ones, within the cap", () => {
  const r = createRing(40);
  r.push("new one");
  r.prepend("old a\n  at f\nold b\nold c");
  assert.deepEqual(splitEntries(r.text()), ["old a\n  at f", "old b", "old c", "new one"]);
  r.prepend("x".repeat(30));
  assert.ok(r.size <= 40);
  assert.equal(splitEntries(r.text()).at(-1), "new one");
});

test("the log is persisted and read back on the next launch", async () => {
  let kept = "2026-12-20T09:00:00.000Z start earlier launch";
  const s = { load: async () => kept, save: async (v) => { kept = v; } };
  await reset({ s, now: () => now });
  log("hello");
  await save();
  assert.deepEqual(splitEntries(kept), ["2026-12-20T09:00:00.000Z start earlier launch", "2026-12-21T10:00:00.000Z hello"]);
});

test("each entry is stamped; a multi-line one keeps its lines together", () => {
  log("console.error: boom\nsecond line");
  assert.deepEqual(lines(), ["2026-12-21T10:00:00.000Z console.error: boom\n    second line"]);
});

test("URLs lose user names, passwords and queries", () => {
  assert.equal(redact("https://me:pw@repo.example/path/Packages?token=abc"), "https://repo.example/path/Packages?…");
  assert.equal(redact("https://repo.example/"), "https://repo.example/");
});

test("source refresh and fetch lines: URL, HTTP status, bytes, ms, parse ms, errors", () => {
  assert.equal(fetchLine({ url: "https://r.example/Packages", status: 200, bytes: 1536, ms: 340.4 }),
    "fetch https://r.example/Packages: HTTP 200, 1.5 KB in 340 ms");
  assert.equal(fetchLine({ url: "https://r.example/Packages", status: 503, ms: 30000, error: new Error("the repo answered HTTP 503") }).split("\n")[0],
    "fetch https://r.example/Packages: HTTP 503, failed after 30000 ms: the repo answered HTTP 503");
  assert.equal(sourceLine({ url: "https://r.example/", bytes: 3 * 1024 * 1024, ms: 1200, parseMs: 85, count: 1234 }),
    "source https://r.example/ (load): 3.0 MB in 1200 ms, parsed in 85 ms, 1234 packages");
  assert.equal(sourceLine({ url: "https://r.example/", what: "refresh", ms: 60000, error: "Not Responding" }),
    "source https://r.example/ (refresh): failed after 60000 ms: Not Responding");
  assert.equal(bridgeLine("signing.sign", 7000), "bridge signing.sign answered after 7000 ms");
});

test("an Error's code, message and stack frames", () => {
  const e = Object.assign(new Error("no network"), { code: "network" });
  const t = errorText(e);
  assert.match(t, /^network: no network\n {4}at /);
  assert.equal(errorText({ a: 1 }), '{"a":1}');
});

test("a Sources refresh logs one line per source, with its count or its error", async () => {
  const backend = {
    text: async (url) => {
      if (url === "https://ok.example/Release") throw Object.assign(new Error("not found"), { code: "not_found" });
      throw new Error("the repo answered HTTP 500");
    },
    packages: async (dir) => {
      if (dir === "https://ok.example/") { now += 250; return { text: "Package: a\nVersion: 1\nArchitecture: iphoneos-arm64\n\nPackage: b\nVersion: 1\nArchitecture: all\n" }; }
      throw new Error("the repo answered HTTP 500");
    },
  };
  const ok = await refreshSource(backend, { uri: "https://ok.example/", dist: "./" });
  assert.equal(ok.count, 2);
  await refreshSource(backend, { uri: "https://bad.example/", dist: "./" });
  const got = lines().map((l) => l.split("\n")[0]);
  assert.deepEqual(got, [
    "2026-12-21T10:00:00.250Z source https://ok.example/ (refresh): in 250 ms, 2 packages",
    "2026-12-21T10:00:00.250Z source https://bad.example/ (refresh): failed after 0 ms: the repo answered HTTP 500",
  ]);
});

test("the shell's and the proxy's fetches are timed, answered or failed", async () => {
  await timedNet("net.packages", { dir: "https://r.example/" }, Promise.resolve({ text: "x".repeat(2048) }));
  now += 120;
  await timedNet("net.fetch", { url: "https://r.example/Release" }, Promise.reject(Object.assign(new Error("timed out"), { code: "timeout" }))).catch(() => {});
  await timedNet("apt.list", {}, Promise.resolve("ignored"));
  const res = { status: 200, headers: { get: (h) => (h === "content-length" ? "10" : null) } };
  await timedFetch("https://r.example/x?k=1", Promise.resolve(res));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(lines().map((l) => l.split("\n")[0]), [
    "2026-12-21T10:00:00.000Z fetch https://r.example/Packages: HTTP 200, 2.0 KB in 0 ms",
    "2026-12-21T10:00:00.120Z fetch https://r.example/Release: failed after 0 ms: timeout: timed out",
    "2026-12-21T10:00:00.120Z fetch https://r.example/x?…: HTTP 200, 10 bytes in 0 ms",
  ]);
});

test("bridge calls that fail or take over 5 s get a line; ui.* only when it fails", async () => {
  let t = 0;
  const answers = { "a.fast": () => Promise.resolve(1), "a.slow": () => { t += SLOW_MS + 1; return Promise.resolve(2); },
    "ui.alert": () => { t += 60_000; return Promise.resolve(0); }, "a.bad": () => Promise.reject(Object.assign(new Error("nope"), { code: "refused" })) };
  const native = { call: (m) => answers[m]() };
  wrapBridge(native, { now: () => t });
  wrapBridge(native, { now: () => t }); // once only
  assert.equal(await native.call("a.fast"), 1);
  assert.equal(await native.call("a.slow"), 2);
  await native.call("ui.alert");
  await assert.rejects(native.call("a.bad"), /nope/);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(lines().map((l) => l.slice(25).split("\n")[0]),
    ["bridge a.slow answered after 5001 ms", "bridge a.bad failed after 0 ms: refused: nope"]);
});

test("the page's and the app's logs merge by time, each tagged", () => {
  const web = "2026-12-21T10:00:01.000Z route #/sources\n2026-12-21T10:00:03.000Z console.error: x\n    at f";
  const app = "2026-12-21T10:00:00.000Z launch 1.5 (3)\n2026-12-21T10:00:02.000Z bridge net.packages failed";
  assert.equal(mergeLogs({ page: web, app }), [
    "2026-12-21T10:00:00.000Z [app] launch 1.5 (3)",
    "2026-12-21T10:00:01.000Z [page] route #/sources",
    "2026-12-21T10:00:02.000Z [app] bridge net.packages failed",
    "2026-12-21T10:00:03.000Z [page] console.error: x\n    at f",
  ].join("\n"));
});

test("the shared file: device, iOS, build, the merged log, then the Console Logs", () => {
  const out = allLogsText({ info: { mode: "sideload", version: "1.5.2", build: "88", ios: "27.2", machine: "iPhone16,1" },
    web: "2026-12-21T10:00:01.000Z route #/", native: "2026-12-21T10:00:00.000Z launch",
    runs: [{ title: "Install Delta", at: T0, status: "Failed", text: "» Downloading\n" }], now: T0 });
  const l = out.split("\n");
  assert.equal(l[1], `${NAME}: 1.5.2 (88), Lite`);
  assert.equal(l[2], "iOS: 27.2");
  assert.equal(l[3], "Device: iPhone16,1");
  assert.match(out, /\[app\] launch\n.*\[page\] route #\//);
  assert.match(out, /== Console Logs \(1\) ==\n\n-- Install Delta · 2026-12-21T10:00:00.000Z · Failed\n» Downloading\n$/);
  assert.equal(fileName(T0), `${NAME} Logs 2026-12-21 10-00.txt`);
});

test("Report an Issue asks for the shared file", () => {
  assert.match(issueBody({ mode: "jailbreak" }), /attach the file from Settings > Console Logs > Share All Logs/);
  assert.match(issueBody({ mode: "site" }), /Download All Logs/);
});
