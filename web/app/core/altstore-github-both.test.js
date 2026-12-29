// F651: a GitHub repo whose releases carry both tweaks and .ipa files is added as both a Tweak Source and an app source.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { withAltSources, altKey } from "./altstore.js";
import { sourceCalls } from "./sources.js";
import { forgetGithubRepo, releasesApiUrl, githubToAlt, githubPackageId } from "./github.js";
import { countInjectable } from "./tweaks.js";
import { fakeIndexedDB } from "../fakes.test-helper.js";

const PAGE = "https://github.com/itzzace/ytkace";
const TWEAK = "deb:https://github.com/itzzace/ytkace/:./";
const APP = altKey(releasesApiUrl({ user: "itzzace", repo: "ytkace" }));
const asset = (name) => ({ name, size: 10, browser_download_url: `${PAGE}/releases/download/v1/${name}` });
const RELEASES = ["v1.1", "v1.0"].map((tag) => ({ tag_name: tag, html_url: `${PAGE}/releases/tag/${tag}`,
  assets: [asset(`ytkace_${tag}.deb`), asset(`YTKACE_${tag}.ipa`)] }));

let offline = false;
const backend = {
  async text(url) {
    if (offline) throw new Error("offline");
    return JSON.stringify(url.includes("/releases") ? RELEASES : { name: "ytkace" });
  },
};

// The sideload app's list (`github`: Tweak Sources are kept), or the website's (not kept).
function list({ github = true } = {}) {
  const idb = fakeIndexedDB();
  const calls = sourceCalls(backend, { indexedDB: idb, tweakDefaults: [], github, count: async (t) => countInjectable(t) });
  return withAltSources(calls, backend, { indexedDB: idb, aptAllowed: github });
}
const keys = async (s) => (await s.sources()).map((x) => x.key).sort();

beforeEach(() => { offline = false; forgetGithubRepo(); });

test("Add Source saves both records, and adding it again is Already Added", async () => {
  const s = list();
  const saved = await s.addSource(PAGE);
  assert.equal(saved.key, TWEAK);
  assert.equal(saved.alreadyAdded, undefined);
  assert.deepEqual(await keys(s), [APP, TWEAK].sort());
  const app = (await s.sources()).find((x) => x.key === APP);
  assert.equal(app.format, "github");
  assert.equal(app.count, 1);
  for (const input of [PAGE, `${PAGE}/releases`]) assert.equal((await s.addSource(input)).alreadyAdded, true, input);
  offline = true;
  forgetGithubRepo();
  assert.equal((await s.addSource(PAGE)).alreadyAdded, true, "no need to read GitHub");
});

test("a Tweak Source with no app source beside it gets one when added again", async () => {
  const s = list();
  await s.addSource(PAGE);
  await s.removeSource(APP);
  offline = true;
  forgetGithubRepo();
  assert.equal((await s.addSource(PAGE)).alreadyAdded, true, "GitHub can't be read: still in the list");
  offline = false;
  const saved = await s.addSource(PAGE);
  assert.equal(saved.key, APP);
  assert.equal(saved.alreadyAdded, undefined);
  assert.deepEqual(await keys(s), [APP, TWEAK].sort());
});

test("a removed Tweak Source comes back beside the app source", async () => {
  const s = list();
  await s.addSource(PAGE);
  await s.removeSource(TWEAK);
  assert.equal((await s.addSource(PAGE)).key, TWEAK);
  assert.deepEqual(await keys(s), [APP, TWEAK].sort());
});

test("Edit Source of the app source hands it back, so the screen doesn't remove it", async () => {
  const s = list();
  await s.addSource(PAGE);
  await s.removeSource(TWEAK);
  assert.equal((await s.addSource(PAGE, { replaces: APP })).key, APP);
  assert.deepEqual(await keys(s), [APP, TWEAK].sort());
});

test("the app has its own id, so it and the tweak don't take each other's row", () => {
  const id = githubPackageId({ user: "itzzace", repo: "ytkace" });
  assert.equal(githubToAlt(RELEASES).apps[0].bundleIdentifier, `${id}.ipa`);
  const only = RELEASES.map((r) => ({ ...r, assets: r.assets.filter((a) => a.name.endsWith(".ipa")) }));
  assert.equal(githubToAlt(only).apps[0].bundleIdentifier, id, "an .ipa-only repo keeps the id its installs are filed under");
});

test("where Tweak Sources aren't kept, only the app source is saved", async () => {
  const s = list({ github: false });
  assert.equal((await s.addSource(PAGE)).key, APP);
  assert.deepEqual(await keys(s), [APP]);
});
