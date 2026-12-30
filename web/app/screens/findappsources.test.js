// B272: core/appsources.js's directory of app sources: Recommended's first, then the checked extras, never one on the
// piracy list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECOMMENDED_SOURCES } from "../core/recommended.js";
import { APP_SOURCE_DIRECTORY, findAppSources } from "../core/appsources.js";
import { sourceWarning } from "../core/warnings.js";
import { PIRACY_HOSTS } from "../core/piracy-list.js";

test("B272: the directory: Recommended's app sources first, then the checked extras, each URL once, no APT repos", () => {
  const recs = findAppSources(RECOMMENDED_SOURCES);
  const recApps = RECOMMENDED_SOURCES.filter((r) => !r.jailbreak);
  assert.deepEqual(recs.slice(0, recApps.length).map((r) => r.name), recApps.map((r) => r.name));
  assert.ok(APP_SOURCE_DIRECTORY.length >= 4);
  assert.ok(recs.every((r) => !r.jailbreak));
  assert.equal(new Set(recs.map((r) => r.url.toLowerCase().replace(/\/+$/, ""))).size, recs.length);
  for (const r of APP_SOURCE_DIRECTORY) {
    assert.equal(sourceWarning(r.url), null, `${r.name} is on the piracy list`);
    assert.match(r.url, /^https:\/\//, `${r.name}: https only`);
    assert.ok(["dev", "modded"].includes(r.tag), `${r.name}: a group`);
    assert.ok(r.why.length > 20, `${r.name}: says what it carries`);
  }
  const dup = { ...APP_SOURCE_DIRECTORY[0], name: "Copy", url: APP_SOURCE_DIRECTORY[0].url + "/" };
  const bad = { kind: "source", name: "Bad", tag: "dev", url: `https://${PIRACY_HOSTS[0]}/apps.json`, why: "x" };
  const out = findAppSources(RECOMMENDED_SOURCES, { blocked: (u) => Boolean(sourceWarning(u)), directory: [...APP_SOURCE_DIRECTORY, dup, bad] });
  assert.ok(!out.some((r) => r.name === "Copy"), "a URL already listed is left out");
  assert.ok(!out.some((r) => r.name === "Bad"), "a piracy-listed source is never listed");
});
