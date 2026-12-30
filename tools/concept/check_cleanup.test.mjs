// check.mjs leaves no Chromium and no /tmp/ifizbox-concept-* profile behind, however its run ends: a signal mid-run, a
// thrown error, a Chromium that ignores SIGTERM. Needs Chromium and /proc.
//
//   node --test tools/concept/check_cleanup.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CHECK = join(dirname(fileURLToPath(import.meta.url)), "check.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Just enough of a concept page to get the checks into their run: the app's frame stays empty, so they wait for it.
// Without the Mode buttons, clicking one throws.
const page = (modeButtons) => `<!doctype html><title>stub</title>
<select id="theme"><option>light:classic</option></select><select id="device"><option>iphone-se</option></select>
<div id="mode">${modeButtons ? ["jailbreak", "sideload", "site"].map((m) => `<button id="mode-${m}">${m}</button>`).join("") : "<button></button>".repeat(3)}</div>
<button id="startpage"></button><iframe id="app"></iframe><div id="errors"></div>
<script type="application/json" id="concept-meta">{"palettes":{}}</script>`;

// The processes whose command line names a profile under dir (only read here; what gets stopped is our own group).
async function withProfile(dir) {
  const found = [];
  for (const pid of (await readdir("/proc")).filter((n) => /^\d+$/.test(n))) {
    const cmd = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
    if (cmd.includes(join(dir, "ifizbox-concept-"))) found.push(Number(pid));
  }
  return found;
}
const profiles = async (dir) => (await readdir(dir)).filter((n) => n.startsWith("ifizbox-concept-"));
async function until(what, ok, ms = 20000) {
  const end = Date.now() + ms;
  while (!(await ok())) { if (Date.now() > end) assert.fail(`timed out: ${what}`); await sleep(100); }
}

// Runs check.mjs with its own TMPDIR, calls during(child, output, dir), waits for it to exit and checks nothing is left.
async function run(t, html, during, env = {}) {
  // a short name: Chromium puts a socket under TMPDIR and won't start when its path passes 107 bytes (the gate's is long)
  const dir = await mkdtemp(join(tmpdir(), "cc-"));
  await writeFile(join(dir, "page.html"), html);
  // detached: its own process group, so whatever it leaks can be stopped by its pid
  const child = spawn(process.execPath, [CHECK, join(dir, "page.html")], { detached: true, env: { ...process.env, TMPDIR: dir, ...env } });
  let output = "";
  child.stdout.on("data", (d) => { output += d; });
  child.stderr.on("data", (d) => { output += d; });
  let end = null;
  child.on("exit", (code, signal) => { end = { code, signal }; });
  t.after(async () => {
    try { process.kill(-child.pid, "SIGKILL"); } catch {} // the group is gone when nothing leaked
    await sleep(500);
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  await during(child, () => output, dir);
  await until(`check.mjs to exit\n${output}`, () => end);
  // Chromium's own children go a moment after it does; a leaked browser stays
  const gone = Date.now() + 3000;
  while ((await withProfile(dir)).length && Date.now() < gone) await sleep(100);
  assert.deepEqual(await withProfile(dir), [], `processes left with the profile\n${output}`);
  assert.deepEqual(await profiles(dir), [], `profile folders left\n${output}`);
  return { ...end, output };
}

for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130], ["SIGHUP", 129]]) {
  test(`${signal} mid-run`, async (t) => {
    const end = await run(t, page(true), async (child, output, dir) => {
      await until("the run to start", () => output().includes("device and mode controls"));
      assert.notDeepEqual(await withProfile(dir), [], "Chromium runs with the profile");
      await sleep(500);
      child.kill(signal);
    });
    assert.equal(end.code, code, end.output);
  });
}

test("a thrown error mid-run", async (t) => {
  const end = await run(t, page(false), async () => {});
  assert.equal(end.code, 1, end.output);
  assert.match(end.output, /eval: TypeError/);
});

test("a Chromium that ignores SIGTERM is killed", async (t) => {
  const stubs = await mkdtemp(join(tmpdir(), "check-cleanup-stub-"));
  t.after(() => rm(stubs, { recursive: true, force: true }));
  const stub = join(stubs, "chromium");
  await writeFile(stub, "#!/bin/sh\ntrap '' TERM\nwhile :; do sleep 1; done\n", { mode: 0o755 });
  const end = await run(t, page(true), async (child, output, dir) => {
    await until("the stub to start", async () => (await withProfile(dir)).length);
    child.kill("SIGTERM");
  }, { CHROMIUM: stub });
  assert.equal(end.code, 143, end.output);
});
