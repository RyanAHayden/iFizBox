// The app starts: index.html in headless Chromium, as the website, the jailbreak app and the sideload app (a fake
// `ifizboxNative` shaped like native/bridge.js, every call answered with null and app.info with the build's mode),
// with an older build's stored settings. It passes once app.js has run to its end (#boot, the Loading screen, gone)
// with no uncaught exception. Unit tests import the modules they test, not app.js, so a module that fails to load
// (a SyntaxError, a missing export, an import cycle's TDZ error) or a throw on the way through app.js leaves the
// phone on Loading with every other test green. Skipped where there's no Chromium.
//   IFIZBOX_WEB_DIR=<dir> runs it against another copy of web/app (a built app's Payload/iFizBox.app/web).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join, dirname, extname, normalize } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const root = process.env.IFIZBOX_WEB_DIR || dirname(fileURLToPath(import.meta.url));
const chromium = ["chromium", "chromium-browser", "google-chrome"].find((c) => {
  try { execFileSync("which", [c], { stdio: "ignore" }); return true; } catch { return false; }
});
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Settings an earlier build left in localStorage (no installRoute: it came with Settings > Installation).
const OLD_STORAGE = {
  "ifizbox.appearance": "light", "ifizbox.palette": "classic", "ifizbox.transferDone": "1",
  "ifizbox.signingServer": "https://ifizbox.com", "ifizbox.hiddenSections": "[]", "ifizbox.recentSearches": "[\"a\"]",
};

function bridgeScript(mode, storage) {
  return `(() => {
    try { for (const [k, v] of Object.entries(${JSON.stringify(storage)})) localStorage.setItem(k, v); } catch {}
    addEventListener("unhandledrejection", (e) => console.error("unhandled rejection:", String(e.reason?.stack || e.reason)));
    ${mode === "site" ? "" : `
    const waiting = new Map(); let next = 1;
    globalThis.__natReply = (id, v) => { const w = waiting.get(id); if (w) { waiting.delete(id); w(v); } };
    const call = (method, params) => new Promise((res) => { const id = next++; waiting.set(id, res);
      globalThis.__nat(JSON.stringify({ id, method, params: params || {} })); });
    globalThis.ifizboxApp = true;
    globalThis.ifizboxNative = { call, mode: ${JSON.stringify(mode)}, ${mode === "jailbreak" ? 'jailbreak: "rootless",' : ""} emit() {},
      helper: (words) => call("helper.run", { words }), dpkgStatus: () => call("apt.dpkgStatus") };`}
  })();`;
}

// The threads of this process and all it started (Chromium and its helpers), from /proc: the CPU time each has had
// (ms), and whether it is running or waiting for a CPU or the disk. Empty without a /proc. It walks the children
// only: reading every process on a busy machine four times a second took more CPU than a starved run gets.
function threads(pid = process.pid, all = new Map()) {
  try {
    for (const tid of readdirSync(`/proc/${pid}/task`)) {
      const task = `/proc/${pid}/task/${tid}`;
      if (Number(tid) !== process.pid) { // that one is doing the reading
        const s = readFileSync(`${task}/stat`, "utf8"), f = s.slice(s.lastIndexOf(")") + 2).split(" ");
        all.set(tid, { cpu: (Number(f[11]) + Number(f[12])) * 10, waiting: f[0] === "R" || f[0] === "D" });
      }
      for (const child of readFileSync(`${task}/children`, "utf8").split(" ")) if (child) threads(child, all);
    }
  } catch { /* it exited */ }
  return all;
}

// A hang guard that the machine's load doesn't run down (the run's processes are SCHED_IDLE, so a healthy Chromium can
// wait minutes for a CPU). Call it every 250 ms or so; true once `limit` ms have counted. It looks once a second (a
// look is not free on a starved run). The time since the last look counts when this one is on time (within `late` ms)
// and no thread is waiting for a CPU or the disk: then what hasn't happened yet isn't the machine's doing. Otherwise
// only the CPU time the threads got counts (`late` at most), so a page that spins still runs out. A hung page on a
// machine that stays busy is left to the test's own timeout.
function hangGuard(limit, sample, { every = 1000, late = 1500, now = () => performance.now() } = {}) {
  let used = 0, last = now(), before = sample();
  return () => {
    const t = now(), passed = t - last;
    if (passed < every) return used >= limit;
    const after = sample();
    let cpu = 0, waiting = false;
    for (const [tid, th] of after) { cpu += Math.max(0, th.cpu - (before.get(tid)?.cpu ?? 0)); waiting ||= th.waiting; }
    used += waiting || passed > late ? Math.min(cpu, late) : passed;
    last = t; before = after;
    return used >= limit;
  };
}

async function boot(port, mode) {
  const prof = await mkdtemp(join(tmpdir(), "ifizbox-startup-"));
  // Port 0: Chromium picks a free port and writes it to <profile>/DevToolsActivePort, so two Chromiums at once
  // (other gates, the build's bundled-web run beside this one) can't meet on a guessed port and attach to each other.
  const chrome = spawn(chromium, ["--headless", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "about:blank"], { stdio: "ignore", detached: true });
  const errors = [];
  // Chromium cancels the requests in flight when this machine's interfaces or addresses change (a VPN, a container).
  // A cancelled import leaves the page on Loading without a word, so that boot says nothing about the app.
  let cut = false;
  try {
    let ws, dport;
    for (const hung = hangGuard(60_000, threads); !ws && !hung();) {
      try {
        dport ??= Number((await readFile(join(prof, "DevToolsActivePort"), "utf8")).split("\n")[0]) || undefined;
        if (dport) { const p = (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find((t) => t.type === "page"); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); }
      } catch {}
      if (!ws) await sleep(200);
    }
    assert.ok(ws, "Chromium's DevTools didn't come up");
    await new Promise((r) => ws.addEventListener("open", r));
    let id = 0; const pend = new Map();
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
      if (m.method === "Network.loadingFailed") {
        cut ||= m.params.errorText === "net::ERR_NETWORK_CHANGED";
      } else if (m.method === "Runtime.exceptionThrown") {
        const d = m.params.exceptionDetails;
        errors.push(`${d.exception?.description?.split("\n")[0] ?? d.text} (${d.url?.split("/").pop()}:${d.lineNumber + 1})`);
      } else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
        const text = m.params.args.map((a) => a.value ?? a.description).join(" ");
        if (text.startsWith("unhandled rejection:")) errors.push(text.split("\n")[0]);
      } else if (m.method === "Runtime.bindingCalled" && m.params.name === "__nat") {
        const { id: cid, method } = JSON.parse(m.params.payload);
        const value = method === "app.info" ? { version: "0.0.0", build: "1", ios: "27.0", mode, machine: "iPhone16,1", markers: [] } : null;
        send("Runtime.evaluate", { expression: `__natReply(${cid}, ${JSON.stringify(value)})` });
      }
    });
    await send("Network.enable");
    await send("Runtime.enable");
    await send("Page.enable");
    if (mode !== "site") await send("Runtime.addBinding", { name: "__nat" });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: bridgeScript(mode, OLD_STORAGE) });
    await send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
    let booted = false, asking = false;
    // Not a speed limit, a hang guard. Wall-clock ones (15 s, then 90 s) failed healthy boots on a loaded machine.
    // The question isn't awaited here: a page that spins never answers, and the guard has to go on counting.
    const hung = hangGuard(90_000, threads);
    while (!booted && !cut && !hung()) {
      if (!asking) {
        asking = true;
        send("Runtime.evaluate", { expression: "document.readyState === 'complete' && !document.getElementById('boot')", returnByValue: true })
          .then((r) => { asking = false; booted ||= r.result?.result?.value === true; });
      }
      await sleep(250);
    }
    await sleep(500); // a rejection from the first page's own calls
    ws.close();
    return { booted, errors, cut };
  } finally {
    const exited = new Promise(r => chrome.exitCode !== null || chrome.signalCode ? r() : chrome.once("exit", r));
    // Kill the whole group: helper processes (renderer, GPU) keep writing the cache after the main one dies.
    try { process.kill(-chrome.pid, "SIGKILL"); } catch { chrome.kill("SIGKILL"); }
    await Promise.race([exited, sleep(10_000)]);
    // Still retry on ENOTEMPTY; a temp dir left behind is harmless, so cleanup never fails the test.
    try { await rm(prof, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 }); } catch { /* temp dir */ }
  }
}

test("the hang guard counts idle time and CPU time, not time spent waiting for a CPU", () => {
  let t = 0, cpu = 0, waiting = false;
  const guard = hangGuard(1000, () => new Map([["1", { cpu, waiting }]]), { every: 100, late: 500, now: () => t });
  const tick = (ms, used, wait) => { t += ms; cpu += used; waiting = wait; return guard(); };
  for (let i = 0; i < 1000; i++) assert.equal(tick(250, 0, true), false, "waiting for a CPU: nothing counts");
  for (let i = 0; i < 1000; i++) assert.equal(tick(60_000, 0, false), false, "a late call: the machine was busy");
  assert.equal(tick(500, 0, false), false, "idle: 500 ms");
  assert.equal(tick(400, 400, true), false, "spinning: 900 ms");
  assert.equal(tick(9000, 100, true), true);
});

test("index.html starts in every mode (no Loading screen left, no uncaught error)", { skip: !chromium && "no Chromium", timeout: 600_000 }, async () => {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    try {
      const body = await readFile(join(root, path === "/" ? "index.html" : path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] || "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    for (const mode of ["sideload", "jailbreak", "site"]) {
      let result;
      for (let tries = 0; tries < 10 && (!result || result.cut); tries++) result = await boot(server.address().port, mode);
      const { booted, errors, cut } = result;
      assert.ok(!cut, `${mode}: the network changed during all 10 boots`);
      assert.deepEqual(errors, [], `${mode}: errors at startup`);
      assert.ok(booted, `${mode}: still on the Loading screen`);
    }
  } finally { server.close(); }
});
