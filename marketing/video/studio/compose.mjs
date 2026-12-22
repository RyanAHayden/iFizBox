#!/usr/bin/env node
/**
 * Real-iOS Studio Video Compositor for iFizBox.
 *
 * Takes a JSON project spec referencing one or more real iOS MP4 recordings
 * (simbox or real iPhone), renders 4:5 (1080x1350), 9:16 (1080x1920), and/or
 * 16:9 (1920x1080) at 60 fps (or spec.fps), generates music + tactile UI SFX
 * via audio.py, and muxes into a social-ready BT.709 H.264 + AAC MP4.
 *
 * Usage:
 *   node marketing/video/studio/compose.mjs <spec.json> <out-dir> [--formats 4x5,9x16,16x9] [--stills t1,t2]
 */
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { join, normalize, resolve, extname, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const formatsArg = opt("--formats", "4x5,9x16,16x9");
const stillsArg = opt("--stills", null);
const fpsOverride = opt("--fps", null);
const [specPathArg, outDirArg] = args;
if (!specPathArg || !outDirArg) {
  console.error("usage: compose.mjs <spec.json> <out-dir> [--formats 4x5,9x16,16x9] [--stills t1,t2] [--fps 60]");
  process.exit(64);
}
const specPath = resolve(specPathArg);
const outDir = resolve(outDirArg);
const spec = JSON.parse(await readFile(specPath, "utf8"));
const FPS = Number(fpsOverride || spec.fps || 60);

const FORMATS = {
  "4x5": { w: 1080, h: 1350 },
  "9x16": { w: 1080, h: 1920 },
  "16x9": { w: 1920, h: 1080 },
};

const requestedFormats = formatsArg.split(",").map((s) => s.trim()).filter(Boolean);
for (const f of requestedFormats) {
  if (!FORMATS[f]) { console.error("unknown format:", f); process.exit(64); }
}

await mkdir(outDir, { recursive: true });
const workDir = join(outDir, "_work", spec.id);
await mkdir(workDir, { recursive: true });

// 1. Probe and unpack each referenced clip to high-quality JPEG frames at FPS
const meta = { clips: {} };
for (const [clipName, clipDef] of Object.entries(spec.clips)) {
  const mp4 = resolve(dirname(specPath), clipDef.file);
  const probe = spawnSync("ffprobe", [
    "-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=width,height,r_frame_rate,duration",
    "-show_entries", "format=duration",
    "-of", "json", mp4,
  ], { encoding: "utf8" });
  if (probe.status !== 0) { console.error("ffprobe failed:", mp4, probe.stderr); process.exit(1); }
  const pj = JSON.parse(probe.stdout);
  const st = pj.streams[0];
  const dur = Number(st.duration || pj.format.duration);

  const framesDir = join(workDir, "frames", clipName);
  const doneFile = join(framesDir, "done.json");
  const mp4Stat = await stat(mp4);
  let info = null;
  try {
    const cached = JSON.parse(await readFile(doneFile, "utf8"));
    if (cached.mtimeMs === mp4Stat.mtimeMs && cached.fps === FPS && cached.crop === (clipDef.crop || "")) {
      info = cached;
    }
  } catch {}

  if (!info) {
    await rm(framesDir, { recursive: true, force: true });
    await mkdir(framesDir, { recursive: true });
    const vfParts = [`fps=${FPS}`];
    if (clipDef.crop) vfParts.push(`crop=${clipDef.crop}`);
    // Downscale nicely to 603px wide (1.5x of 402pt phone display) for crispness + fast decode
    vfParts.push("scale=603:-2:flags=lanczos");
    const r = spawnSync("ffmpeg", [
      "-loglevel", "error", "-i", mp4,
      "-vf", vfParts.join(","),
      "-q:v", "2", join(framesDir, "%05d.jpg"),
    ], { stdio: "inherit" });
    if (r.status !== 0) { console.error("ffmpeg unpack failed:", mp4); process.exit(1); }
    const countRes = spawnSync("sh", ["-c", `ls -1 "${framesDir}"/*.jpg | wc -l`], { encoding: "utf8" });
    const frames = Number(countRes.stdout.trim());
    info = { w: Number(st.width), h: Number(st.height), fps: FPS, duration: dur, frames, mtimeMs: mp4Stat.mtimeMs, crop: clipDef.crop || "" };
    await writeFile(doneFile, JSON.stringify(info));
    console.log(`unpacked ${clipName}: ${frames} frames (${dur.toFixed(2)}s @ ${FPS}fps)`);
  }
  meta.clips[clipName] = info;
}

// Compute duration + build audio cues
let contentEnd = 0;
for (const seg of spec.segments) {
  const c = meta.clips[seg.clip];
  const from = seg.from ?? 0;
  const to = seg.to ?? c.duration;
  contentEnd += (to - from) / (seg.speed || 1.0);
}
const totalDuration = Math.ceil((contentEnd + (spec.outroDuration ?? 2.6)) * 60) / 60;

// 2. Generate studio audio track (unless --stills only)
const audioPath = join(workDir, `${spec.id}.m4a`);
if (!stillsArg) {
  const cues = [...(spec.audio?.cues || [])];
  if (spec.audio?.autoBadge !== false) {
    for (const cap of (spec.captions || [])) {
      if (cap.from > 0.15) cues.push({ t: cap.from, kind: "badge", gain: 0.7 });
    }
  }
  cues.push({ t: contentEnd + 0.30, kind: "success", gain: 0.85 });
  const cuesFile = join(workDir, "cues.json");
  await writeFile(cuesFile, JSON.stringify(cues, null, 2));
  const ar = spawnSync("python3", [
    join(here, "audio.py"),
    "--duration", String(totalDuration),
    "--style", spec.audio?.style || "upbeat",
    "--music-gain", String(spec.audio?.musicGain ?? 0.68),
    "--seed", String(spec.audio?.seed ?? 42),
    "--cues", cuesFile,
    "--out", audioPath,
  ], { stdio: "inherit" });
  if (ar.status !== 0) { console.error("audio.py failed"); process.exit(1); }
}

// 3. Static HTTP server for stage.html, brand.js, icons, spec, meta, and unpacked frames
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript",
  ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json",
  ".svg": "image/svg+xml", ".css": "text/css",
};
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/spec.json") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(spec)); return; }
  if (path === "/meta.json") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(meta)); return; }
  const root = path.startsWith("/frames/") ? workDir : repo;
  const file = join(root, normalize(path));
  if (!file.startsWith(root + "/")) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

// 4. Launch headless Chromium once and render each requested format
const prof = await mkdtemp(join(tmpdir(), "ifz-studio-"));
const port = 9600 + Math.floor(Math.random() * 400);
const chrome = spawn("chromium", [
  "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-crash-reporter", "--hide-scrollbars", "--force-color-profile=srgb",
  `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, XDG_CONFIG_HOME: prof, XDG_CACHE_HOME: prof } });
let chromeErr = "";
chrome.stderr.on("data", (d) => { chromeErr += d.toString(); });
let ff = null;
const cleanup = () => { try { chrome.kill(); } catch {} try { ff?.kill(); } catch {} };
process.on("exit", cleanup);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { cleanup(); process.exit(1); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try {
    const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const p = l.find((t) => t.type === "page");
    if (p) ws = new WebSocket(p.webSocketDebuggerUrl);
  } catch {}
  if (!ws) await sleep(200);
}
if (!ws) { console.error("chromium websocket never came up:", chromeErr.slice(-400)); cleanup(); process.exit(1); }
if (ws.readyState !== WebSocket.OPEN) await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  else if (m.method === "Runtime.exceptionThrown") console.error("page:", m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");

for (const fmt of requestedFormats) {
  const { w, h } = FORMATS[fmt];
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `${base}/marketing/video/studio/stage.html?w=${w}&h=${h}` });
  let duration = null;
  for (let i = 0; i < 100 && !duration; i++) {
    await sleep(150);
    try { duration = await ev("window.ready ? window.ready.then(() => window.DURATION) : null"); } catch {}
  }
  if (!duration) { console.error(`stage.html failed to ready for ${fmt}`); cleanup(); process.exit(1); }

  const shot = async (t, format = "jpeg") => {
    await ev(`window.render(${t}).then(() => new Promise((r) => requestAnimationFrame(() => r(1))))`);
    const r = await send("Page.captureScreenshot", format === "png" ? { format } : { format, quality: 92 });
    return Buffer.from(r.result.data, "base64");
  };

  if (stillsArg) {
    const stillsDir = join(outDir, "stills", `${spec.id}-${fmt}`);
    await mkdir(stillsDir, { recursive: true });
    for (const t of stillsArg.split(",").map(Number)) {
      const p = join(stillsDir, `t${t.toFixed(2).padStart(5, "0")}.png`);
      await writeFile(p, await shot(t, "png"));
      console.log(`still ${fmt} @ ${t}s -> ${p}`);
    }
  } else {
    const outFile = join(outDir, `${spec.id}-${fmt}.mp4`);
    const frames = Math.round(duration * FPS);
    ff = spawn("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
      "-i", audioPath,
      "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p",
      "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:v", "libx264", "-profile:v", "high", "-preset", "medium", "-crf", "18", "-r", String(FPS),
      "-c:a", "copy", "-shortest",
      "-movflags", "+faststart", outFile,
    ], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((r) => ff.on("close", r));
    const t0 = Date.now();
    for (let i = 0; i < frames; i++) {
      const buf = await shot(i / FPS);
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i > 0 && i % 300 === 0) console.log(`[${spec.id}-${fmt}] frame ${i}/${frames} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }
    ff.stdin.end();
    const code = await done;
    ff = null;
    if (code !== 0) { console.error("ffmpeg failed:", code); cleanup(); process.exit(1); }
    console.log(`wrote ${outFile} (${w}x${h}, ${frames} frames, ${duration}s @ ${FPS}fps + AAC audio)`);
  }
}

ws.close();
cleanup();
server.close();
await sleep(250);
await rm(prof, { recursive: true, force: true });
process.exit(0);
