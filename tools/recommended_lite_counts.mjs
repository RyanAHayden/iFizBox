#!/usr/bin/env node
// B653: for each repo of Find Tweak Sources' Popular list, the packages Canister counts against the ones the sideload
// build can inject (core/tweaks.js injectableFromFields, the same check Lite's Search and repo pages use). Real network.
//   node tools/recommended_lite_counts.mjs
import { popularRepos, mapRepos, mapRepoPackages, rankingUrl, repoPackagesUrl, liteRepos, loadInjectable } from "../web/app/core/canister.js";

const get = async (u) => (await fetch(u, { redirect: "follow" })).json();
const jsons = await Promise.all([1, 2].map((r) => get(rankingUrl(r))));
const rows = liteRepos(popularRepos(jsons));
const injectable = await loadInjectable();
console.log("| Repo | Canister count | Lite can install |\n|---|---|---|");
for (const r of rows) {
  let n = "?";
  try {
    const pk = mapRepoPackages(await get(repoPackagesUrl(r.slug)), r);
    n = pk.filter((p) => injectable(p)?.ok).length;
  } catch (e) { n = `error ${e.message}`; }
  console.log(`| ${r.name} | ${r.count} | ${n} |`);
}
