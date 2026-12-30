import test from "node:test";
import assert from "node:assert/strict";
import { runCellular, sayPutBackAtLaunch } from "./cellularrun.js";

const shell = (answers) => ({ call: async (name) => answers[name] });
async function said(f, answers) {
  const titles = [];
  const r = await f(shell(answers), (title) => { titles.push(title); });
  return { r, titles };
}

test("a run's put-back is said, and its answer passed on", async () => {
  for (const [putBack, titles] of [[null, []], ["on", ["Cellular Data Is Back On"]], ["failed", ["Check Cellular Data"]]]) {
    const run = { ok: !putBack, error: putBack && "no_end", putBack };
    assert.deepEqual(await said(runCellular, { "cellular.run": run }), { r: run, titles });
  }
});
test("only a run that worked, with nothing put back, says in passing that cellular data is back on", async () => {
  for (const [run, notices] of [
    [{ ok: true, error: null, putBack: null }, ["Cellular data is back on"]],
    [{ ok: false, error: "no_end", putBack: "on" }, []],
    [{ ok: false, error: "no_end", putBack: "failed" }, []],
    [{ ok: false, error: "ran_out", putBack: null }, []],
  ]) {
    const seen = [];
    await runCellular(shell({ "cellular.run": run }), () => {}, ({ message }) => seen.push(message));
    assert.deepEqual(seen, notices, run.error ?? "ok");
  }
});
test("a closed app's put-back is said at launch", async () => {
  assert.deepEqual((await said(sayPutBackAtLaunch, { "cellular.putBack": { putBack: "on" } })).titles, ["Cellular Data Is Back On"]);
  assert.deepEqual((await said(sayPutBackAtLaunch, { "cellular.putBack": { putBack: null } })).titles, []);
});
