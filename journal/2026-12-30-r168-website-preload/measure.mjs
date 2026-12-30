// Time to DOMContentLoaded (every static module fetched and run) for web/app as is, and with modulepreload tags,
// over local HTTP/2 with a fixed delay per response. Cold visit, then a repeat visit that revalidates by ETag.
// Run from the repo root (needs chromium and openssl): node journal/2026-12-30-r168-website-preload/measure.mjs web/app
import { createSecureServer } from "node:http2";
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, resolve, relative, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const root = resolve(process.argv[2] ?? "web/app");
// The throwaway key, certificate and browser profiles stay out of the repo and go when the script ends.
const tmp = mkdtempSync(join(tmpdir(), "preload-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true, maxRetries: 10 }));
const key = join(tmp, "k.pem"), cert = join(tmp, "c.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
  "-subj", "/CN=localhost", "-keyout", key, "-out", cert], { stdio: "ignore" });

const re = /^\s*(?:import|export)\s+(?:[^'"();]*?\s+from\s+)?["'](\.{1,2}\/[^"']+)["']/gm;
const graph = new Set([resolve(root, "app.js")]);
for (const file of graph) for (const m of readFileSync(file, "utf8").matchAll(re)) graph.add(resolve(dirname(file), m[1]));
const links = [...graph].slice(1).map((f) => `<link rel="modulepreload" href="${relative(root, f)}">`).join("\n");

const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
let delay = 0, preload = false, done = null, requests = 0;

const server = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const url = new URL(req.url, "https://localhost");
  if (url.pathname === "/__done") { res.end(); done?.(Number(url.searchParams.get("t"))); return; }
  requests++;
  setTimeout(() => {
    let file = join(root, url.pathname === "/" ? "index.html" : url.pathname);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    let body = readFileSync(file);
    if (file === join(root, "index.html")) {
      let html = body.toString().replace("<head>", "<head><script>addEventListener('DOMContentLoaded',()=>fetch('/__done?t='+performance.now()))</script>");
      if (preload) html = html.replace('<script type="module" src="app.js">', links + '\n<script type="module" src="app.js">');
      body = Buffer.from(html);
    }
    const etag = '"' + createHash("md5").update(body).digest("hex") + '"';
    const head = { "content-type": types[extname(file)] ?? "application/octet-stream", etag,
      "cache-control": "public, max-age=0, must-revalidate" };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, head); res.end(); return; }
    res.writeHead(200, head);
    res.end(body);
  }, delay);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = server.address().port;

async function visit(profile) {
  requests = 0;
  const got = new Promise((ok, bad) => { done = ok; setTimeout(() => bad(new Error("timeout")), 60000).unref(); });
  const child = spawn("chromium", ["--headless=new", "--no-first-run", "--ignore-certificate-errors",
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", `https://localhost:${port}/`], { stdio: "ignore" });
  const gone = new Promise((ok) => child.once("exit", ok));
  try {
    const t = await got;
    const n = requests;
    await new Promise((ok) => setTimeout(ok, 1500)); // let the cache reach disk
    return { ms: Math.round(t), requests: n };
  } finally {
    child.kill("SIGTERM");
    await gone;
  }
}

console.log("modules", graph.size);
for (const rtt of [50, 150, 300]) {
  const res = { false: { cold: [], warm: [] }, true: { cold: [], warm: [] } };
  for (let i = 0; i < 5; i++) {
    for (const p of i % 2 ? [true, false] : [false, true]) {
      delay = rtt; preload = p;
      const profile = mkdtempSync(join(tmp, "prof-"));
      res[p].cold.push((await visit(profile)).ms);
      res[p].warm.push((await visit(profile)).ms);
      rmSync(profile, { recursive: true, force: true, maxRetries: 10 });
    }
  }
  const mid = (a) => [...a].sort((x, y) => x - y)[2];
  for (const p of [false, true]) {
    console.log(`delay ${rtt} ms, preload ${p ? "yes" : "no "}: first ${mid(res[p].cold)} [${res[p].cold}], repeat ${mid(res[p].warm)} [${res[p].warm}]`);
  }
}
server.close();
process.exit(0);
