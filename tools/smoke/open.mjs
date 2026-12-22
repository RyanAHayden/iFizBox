#!/usr/bin/env node
// Opens one route of web/app in headless Chromium with the fake bridge, does the steps you give, and saves a 3x shot.
//
//   node tools/smoke/open.mjs <route> [steps...] [--out FILE] [--mode jailbreak|sideload|site] [--dir web/app]
//
//   <route>            e.g. '#/settings/signing/free-id' (the '#/' may be left off)
//   --tap CSS          a real mouse tap at the centre of the last visible element matching CSS
//   --text TEXT        a tap on the last visible a/button/.cell holding TEXT
//   --swipe CSS[:left|:right]   a finger drag across the element (a row swipe; default left), in touch events
//   --edge-back        a finger from the left edge (the swipe back)
//   --pull PX[:FILE]   a finger down PX points from the page top (pull to refresh), shot to FILE while held, then lifted
//   --wait MS          sleep
//   --shot FILE        save a shot now (steps run in the order given; the last shot is --out)
//   --answer METHOD=JSON   what the fake bridge answers for that native call (default null), e.g. to give a page rows
//   --eval JS         run JS in the page and print its value
//   --out FILE         the final shot (default smoke-open.png in the current folder); 390x844 at 3x
//   --mode             jailbreak (default: ifizboxNative, jailbreak rootless), sideload (mode "sideload", no
//                      jailbreak), site (no bridge: the website)
//
// The fake bridge answers every native call null but links.status and links.openSettings (in sideload mode: the
// Safari extension on, with YouTube's domains; else unavailable) and net.fetch (below). GET /apple/status answers {"on": true} (as the Worker does with
// its Apple relay on), so the free Apple ID pages are reachable; every other /apple/ and /api/ path answers 404.
// To see the once-only "Open Links in Your Apps?" alert (sideload, ~4 s after launch), override both calls:
//   --mode sideload --answer 'links.status={"available":true,"apps":{"com.google.ios.youtube":["www.youtube.com"]}}'
//   --answer 'signing.installed={"apps":[{"bundleId":"com.google.ios.youtube","name":"YouTube"}]}' --wait 6000
// Exit 0 done, 1 a step found nothing or the page threw, 2 Chromium didn't start. CHROMIUM=<path> picks the browser.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile, writeFile, mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize, extname, resolve, dirname, basename } from "node:path";

const argv = process.argv.slice(2);
const steps = [];
const answers = {};
let cpu = 1, slowOn = false, hangOn = false, iconsOff = false, realnet = false, ios = "18.1"; // --realnet: net.fetch of other origins really goes out (B653)
const serve = []; // --serve FILE: the file at /fx/<its name>, "{{days:N}}" in it = N days ago (an ISO date)
let route = null, out = "smoke-open.png", mode = "jailbreak", dir = "web/app";
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--out") out = argv[++i];
  else if (a === "--mode") mode = argv[++i];
  else if (a === "--dir") dir = argv[++i];
  else if (a === "--answer") { const [m, ...j] = argv[++i].split("="); answers[m] = JSON.parse(j.join("=")); }
  else if (a === "--eval-file") steps.push({ eval: readFileSync(argv[++i], "utf8") });
  else if (a === "--serve") serve.push(argv[++i]);
  else if (a === "--realnet") realnet = true;
  else if (a === "--cpu") cpu = Number(argv[++i]); // the page's main thread this many times slower (a phone's pace)
  else if (a === "--ios") ios = argv[++i]; // the iOS version the page's user agent says, e.g. 27.0 (B653)
  else if (a === "--edge-back") steps.push({ edge: true });
  else if (a === "--pull") steps.push({ pull: argv[++i] }); // F608: PX[:SHOTFILE] a finger down PX points at the page top, shot while held, then lifted
  else if (["--tap", "--text", "--swipe", "--wait", "--shot", "--eval"].includes(a)) steps.push({ [a.slice(2)]: argv[++i] });
  else if (!route && !a.startsWith("--")) route = a;
  else { console.error(`open: unknown argument ${a}`); process.exit(2); }
}
if (!route) { console.error("usage: node tools/smoke/open.mjs <route> [--tap CSS] [--text T] [--swipe CSS[:left|:right]] [--edge-back] [--wait MS] [--shot FILE] [--eval JS] [--out FILE] [--mode jailbreak|sideload|site]"); process.exit(2); }
if (!["jailbreak", "sideload", "site"].includes(mode)) { console.error(`open: --mode ${mode}`); process.exit(2); }
route = route.startsWith("#") ? route : "#/" + route.replace(/^\/+/, "");
const ROOT = resolve(dir);
const CHROME = process.env.CHROMIUM ?? "chromium";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/apple/status") { res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ on: true })); return; }
  // /slow/<name>: the same file as /fx/<name>, after 8 s once /slowon was asked (to hold a refresh open for a shot)
  if (url.pathname === "/__net" && realnet) {
    try {
      const r = await fetch(url.searchParams.get("u"), { redirect: "follow", headers: { "User-Agent": "iFizBox-smoke/1" }, signal: AbortSignal.timeout(25000) });
      res.writeHead(r.status, { "Content-Type": "application/octet-stream" }).end(Buffer.from(await r.arrayBuffer()));
    } catch { res.writeHead(502).end(); }
    return;
  }
  if (url.pathname === "/slowon") { slowOn = true; res.writeHead(200).end("on"); return; }
  // /fxicon/<name>.png: 404 while /iconsoff was asked (an icon host that is down), else web/app's icon-192.png (T160)
  if (url.pathname === "/iconsoff") { iconsOff = true; res.writeHead(200).end("off"); return; }
  if (url.pathname === "/iconson") { iconsOff = false; res.writeHead(200).end("on"); return; }
  if (url.pathname.startsWith("/fxicon/")) {
    if (iconsOff) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": "image/png" }).end(await readFile(join(ROOT, "icons/icon-192.png")));
    return;
  }
  // /hang/<name>: the same file as /fx/<name> until /hangon was asked, then no answer ever (a source that hangs)
  if (url.pathname === "/hangon") { hangOn = true; res.writeHead(200).end("on"); return; }
  if (url.pathname.startsWith("/hang/")) { if (hangOn) return; url.pathname = "/fx/" + url.pathname.slice(6); }
  if (url.pathname.startsWith("/slow/")) { if (slowOn) await new Promise((r) => setTimeout(r, 8000)); url.pathname = "/fx/" + url.pathname.slice(6); }
  const fx = url.pathname.startsWith("/fx/") && serve.find((f) => basename(f) === url.pathname.slice(4));
  if (fx) {
    const text = (await readFile(fx, "utf8")).replace(/\{\{days:(\d+)\}\}/g, (_, n) => new Date(Date.now() - Number(n) * 864e5).toISOString()).replaceAll("ORIGIN", "http://" + req.headers.host);
    res.writeHead(200, { "Content-Type": "application/json" }).end(text);
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/apple/")) { res.writeHead(404).end(); return; }
  const path = normalize(join(ROOT, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)));
  if (!path.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(path); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const prof = await mkdtemp(join(tmpdir(), "ifizbox-open-"));
let port = 0; // Chromium picks a free port and writes it to <profile>/DevToolsActivePort (no clash with another slot's browser)
const chrome = spawn(CHROME, ["--headless", "--hide-scrollbars", "--no-first-run", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "about:blank"], { stdio: "ignore" });
let chromeFailed = null;
chrome.on("error", (e) => { chromeFailed = e; });
const cleanup = async () => { try { chrome.kill(); } catch {} server.close(); await rm(prof, { recursive: true, force: true }).catch(() => {}); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bail = async (code, msg) => { if (msg) console.error(msg); await cleanup(); process.exit(code); };

let ws;
for (let i = 0; i < 75 && !ws && !chromeFailed; i++) {
  try {
    if (!port) port = Number((await readFile(join(prof, "DevToolsActivePort"), "utf8")).split("\n")[0]);
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const p = list.find((t) => t.type === "page");
    if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); }
  } catch { ws = null; }
  if (!ws) await sleep(200);
}
if (!ws) await bail(2, `open: couldn't start ${CHROME}${chromeFailed ? `: ${chromeFailed.message}` : ""} (set CHROMIUM=<path>)`);

let nextId = 0;
const pending = new Map();
const pageErrors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") pageErrors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++nextId; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(`eval failed: ${r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text}`);
  return r.result?.result?.value;
};

const BRIDGE = mode === "site" ? `try { localStorage.setItem("ifizbox.firstVisit", "later"); } catch {}`
  : `window.ifizboxNative = { jailbreak: ${mode === "jailbreak" ? '"rootless"' : "null"}, mode: ${JSON.stringify(mode)}, call: async (m, p) => { const a = (${JSON.stringify(answers)})[m]; if (a !== undefined) return a;
    if (m === "net.fetch") { const own = new URL(p.url).origin === location.origin; if (!own && !${realnet}) return { status: 404, headers: {}, body: "" }; const r = await fetch(own ? p.url : "/__net?u=" + encodeURIComponent(p.url)); const b = new Uint8Array(await r.arrayBuffer()); let s = ""; for (const c of b) s += String.fromCharCode(c); return { status: r.status, headers: {}, body: btoa(s) }; }
    if (m === "links.status") return ${mode === "sideload"} ? { available: true, apps: { "com.google.ios.youtube": ["www.youtube.com", "m.youtube.com", "youtube.com", "youtu.be"] }, seen: new Date().toISOString() } : { available: false, apps: {} };
    if (m === "links.openSettings") return ${mode === "sideload"} ? { opened: "safari" } : null;
    return null; } };`;

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
await send("Emulation.setUserAgentOverride", { userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${Number(ios.split(".")[0]) >= 26 ? "18_6" : ios.replace(".", "_")} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${ios} Mobile/15E148 Safari/604.1`, platform: "iPhone" });
if (cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: cpu });
await send("Page.addScriptToEvaluateOnNewDocument", { source: BRIDGE });
await send("Page.navigate", { url: base + route });

const until = async (expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr)) return true; await sleep(100); } return false; };
const settle = () => until("!document.querySelector('.page.is-moving, .sheet.is-moving') && !document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)", 4000);
const shot = async (file) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  await mkdir(dirname(resolve(file)), { recursive: true });
  await writeFile(file, Buffer.from(r.result.data, "base64"));
  console.log(`shot ${file}`);
};
// The centre of the last visible element matching css (holding text), scrolled into view; null if none.
const find = (css, text = "") => ev(`(() => {
  const e = [...document.querySelectorAll(${JSON.stringify(css)})].filter((x) => x.offsetParent && x.getClientRects().length && x.textContent.includes(${JSON.stringify(text)})
    && !x.closest('.page:not(.is-top), [hidden], [aria-hidden=true]')).at(-1);
  if (!e) return null;
  e.scrollIntoView({ block: "center" });
  const r = e.getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2, r.width];
})()`);
const mouse = (type, x, y, buttons = 1) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, pointerType: "mouse" });
const tapAt = async (at) => {
  await sleep(150);
  await mouse("mouseMoved", at[0], at[1], 0);
  await mouse("mousePressed", at[0], at[1]);
  await sleep(60);
  await mouse("mouseReleased", at[0], at[1], 0);
};
const touch = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] });
const drag = async (x0, y, x1) => {
  const dx = x1 > x0 ? 12 : -12;
  await touch("touchStart", x0, y);
  for (let x = x0 + dx; dx > 0 ? x <= x1 : x >= x1; x += dx) { await sleep(16); await touch("touchMove", x, y); }
  await sleep(16);
  await touch("touchEnd", x1, y);
};

let failed = 0;
const miss = (what) => { console.error(`FAIL ${what}`); failed++; };
try {
  if (!(await until("document.querySelector('.page.is-top')", 15000))) miss("the app drew no page");
  await sleep(1500);
  await settle();
  console.log(`route ${await ev("location.hash")}`);
  for (const s of steps) {
    if ("tap" in s) { const at = await find(s.tap); if (at) await tapAt(at); else miss(`--tap ${s.tap}: nothing visible`); await settle(); }
    else if ("text" in s) { const at = await find("a, button, .cell, li", s.text); if (at) await tapAt(at); else miss(`--text ${s.text}: nothing visible`); await settle(); }
    else if ("swipe" in s) {
      const m = /^(.*?)(?::(left|right))?$/.exec(s.swipe);
      const at = await find(m[1]);
      if (!at) { miss(`--swipe ${m[1]}: nothing visible`); continue; }
      const half = Math.min(at[2] / 2 - 4, 150);
      if (m[2] === "right") await drag(at[0] - half, at[1], at[0] + half); else await drag(at[0] + half, at[1], at[0] - half);
      await sleep(300);
      await settle();
    }
    else if ("pull" in s) { // F608: finger down at the top of the page, dragged down PX, shot while held, lifted
      const [px, file] = s.pull.split(":");
      await touch("touchStart", 195, 200);
      for (let y = 200 + 8; y <= 200 + Number(px); y += 8) { await sleep(16); await touch("touchMove", 195, y); }
      await sleep(300);
      if (file) await shot(file);
      await touch("touchEnd", 195, 200 + Number(px));
      await sleep(300);
    }
    else if (s.edge) { await drag(4, 420, 280); await settle(); }
    else if ("wait" in s) await sleep(Number(s.wait));
    else if ("shot" in s) await shot(s.shot);
    else if ("eval" in s) console.log(JSON.stringify(await ev(s.eval)));
  }
  console.log(`route ${await ev("location.hash")}`);
  await shot(out);
} catch (e) { miss(e.message); }
for (const e of pageErrors) miss(`page error: ${e}`);
await cleanup();
process.exit(failed ? 1 : 0);
