// A repo's own Packages index as the rows Canister's package list gives (canister.js mapRepoPackages), newest version of
// each package, by name. Runs as a module worker: a big repo's index (BigBoss) takes long enough to unpack and parse to
// hold a scroll. In: { files: [{ bytes (bzip2) | text }], repo }. Out: { rows } or { error }.
import { parsePackages, description, compareVersions } from "./apt.js";
import { isVisible } from "./catalog.js";
import { mapRepoPackages } from "./canister.js";
import { bunzip2 } from "./unpack.js";

export function indexRows(files, repo) {
  const newest = new Map();
  for (const f of files) {
    for (const st of parsePackages(f.bytes ? new TextDecoder().decode(bunzip2(new Uint8Array(f.bytes))) : f.text, repo.uri)) {
      if (!isVisible(st)) continue;
      const had = newest.get(st.package);
      if (!had || compareVersions(st.version ?? "", had.version ?? "") > 0) newest.set(st.package, st);
    }
  }
  const data = [...newest.values()].map((st) => ({
    package: st.package, name: st.name, description: description(st).short, author: st.author, maintainer: st.maintainer,
    version: st.version, section: st.section, tag: st.tag, architecture: st.architecture, icon_url: st.iconUrl,
    sileo_depiction: st.sileodepiction, depiction: st.depiction, depends: st.depends, pre_depends: st["pre-depends"], price: /cydia::commercial/i.test(st.tag ?? "") ? "Paid" : "",
  }));
  const names = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  return mapRepoPackages({ data }, repo).sort((a, b) => names.compare(a.name, b.name));
}

if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope) {
  globalThis.onmessage = ({ data }) => {
    try { globalThis.postMessage({ rows: indexRows(data.files, data.repo) }); } catch (e) { globalThis.postMessage({ error: String(e?.message ?? e) }); }
  };
}
