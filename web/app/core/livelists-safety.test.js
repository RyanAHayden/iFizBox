// F646: safety entries in the live lists file: they only add to the ones the app ships.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLists, parseLists, useLists, readLists, RECOMMENDED } from "./livelists.js";
import { sourceWarning, SOURCE_WARNINGS, PIRACY_WARNINGS } from "./warnings.js";
import { malwareIpa, malwareHashes, MALWARE_IPAS } from "./malicious.js";
import { exposureOf, patchesFor, EXPLOITABLE_IOS } from "./ios-exposure.js";
import { knownSafe, KNOWN_SAFE, KNOWN_SAFE_EXTRA } from "./safe-sources.js";
import { installSafety } from "../screens/safety.js";

const BUNDLED = readFileSync(new URL("../lists.json", import.meta.url), "utf8");
const NOW = Date.parse("2027-01-10T12:00:00Z");
const SHA = "ab".repeat(32);
const src = (name, url) => ({ kind: "source", name, url, why: `${name}: worth having.` });
const file = (updated, more = {}) => JSON.stringify({ v: 1, updated, recommended: [src("Own", "https://own.example/")], directory: [], ...more });
const link = "https://evidence.example/why";
const SAFETY = {
  warnings: [{ host: "www.Pirate.example", reason: "Cracked apps.", link }],
  malware: [{ bundleId: "com.bad.vpn", versions: ["2.1"], name: "Bad VPN", reason: "It steals logins.", link }, { sha256: SHA.toUpperCase(), name: "Bad", reason: "Bad.", link }],
  exploitable: [{ id: "new", name: "New", cve: "CVE-2027-1", from: "26.0", through: "26.3", fixed: "26.4", link, patches: [{ id: "evil", name: "Evil", repo: link, link }] }],
  knownSafe: [{ url: "https://good.example/repo/", name: "Good", reason: "A known team.", link }],
};

// Every warning, block and listed iOS version the app ships.
function bundledInForce() {
  for (const w of [...SOURCE_WARNINGS, ...PIRACY_WARNINGS]) assert.equal(sourceWarning(w.host), w, w.host);
  for (const e of EXPLOITABLE_IOS) assert.ok(exposureOf(e.from).entries.includes(e), e.id);
  for (const e of MALWARE_IPAS) assert.equal(malwareIpa(e), e);
}

async function fetched(answer, { bundled = BUNDLED, kept = null } = {}) {
  const state = { kept };
  const l = createLists({
    bundled: async () => bundled, store: { get: () => state.kept, put: (v) => { state.kept = v; } },
    get: async () => new Response(answer), now: () => NOW,
  });
  l.onChange(useLists);
  await l.refresh();
  return { l, state };
}

afterEach(() => useLists(parseLists(BUNDLED)));

test("a fetched malware IPA is refused, by bundle ID and version or by hash", async () => {
  assert.equal(malwareIpa({ bundleId: "com.bad.vpn", version: "2.1" }), null);
  await fetched(file("2027-01-05", SAFETY));
  assert.equal(malwareIpa({ bundleId: "com.bad.vpn", version: "2.1" }).name, "Bad VPN");
  assert.equal(malwareIpa({ bundleId: "com.bad.vpn", version: "2.2" }), null);
  assert.equal(malwareIpa({ sha256: SHA }).name, "Bad");
  assert.deepEqual(malwareHashes(), [SHA]);
  bundledInForce();
});

test("a fetched piracy host warns, its subdomains too, and is not offered", async () => {
  await fetched(file("2027-01-05", { ...SAFETY, recommended: [src("Own", "https://own.example/"), src("Pirate", "https://apt.pirate.example/")] }));
  assert.equal(sourceWarning("https://pirate.example/").reason, "Cracked apps.");
  assert.equal(sourceWarning("apt.pirate.example").host, "pirate.example");
  assert.deepEqual(RECOMMENDED.map((r) => r.name), ["Own"]);
  assert.equal(knownSafe("https://apt.pirate.example/"), null);
  bundledInForce();
});

test("fetched iOS versions are listed, without patch packages", async () => {
  assert.equal(exposureOf("26.2"), null);
  await fetched(file("2027-01-05", SAFETY));
  assert.equal(exposureOf("26.2").fixed, "26.4");
  assert.deepEqual(patchesFor("26.2"), []);
  bundledInForce();
});

test("a fetched Known Safe entry is added, and never overrides a warning", async () => {
  const host = SOURCE_WARNINGS[0].host;
  await fetched(file("2027-01-05", { ...SAFETY, knownSafe: [...SAFETY.knownSafe, { url: `https://${host}/`, name: "No", reason: "No.", link },
    { url: "https://pirate.example/", name: "No", reason: "No.", link }],
    warnings: [...SAFETY.warnings, { host: "apt.procurs.us", reason: "Flagged.", link }, { host, reason: "Fine really.", link }] }));
  assert.equal(knownSafe("https://good.example/repo/").name, "Good");
  assert.equal(knownSafe(`https://${host}/`), null);
  assert.equal(knownSafe("https://pirate.example/"), null);
  assert.equal(knownSafe("https://apt.procurs.us/"), null, "a fetched warning beats the app's Known Safe too");
  assert.equal(sourceWarning(host), SOURCE_WARNINGS[0], "a fetched entry doesn't reword the app's");
  assert.ok(!KNOWN_SAFE.some((e) => e.name === "No"));
});

test("an empty or hostile file leaves every bundled entry in force", async () => {
  const hostile = [
    "", "{}", "[]", "not json", JSON.stringify({ v: 1, updated: "2027-01-05" }),
    file("2027-01-05", { warnings: [], malware: [], exploitable: [], knownSafe: [] }),
    file("2027-01-05", { warnings: null, malware: "none", exploitable: {}, knownSafe: 0 }),
    file("2027-01-05", { warnings: [null, 1, { host: "com", reason: "x", link }, { host: SOURCE_WARNINGS[0].host }],
      malware: [null, {}, { name: "All", reason: "x" }, { sha256: [SHA], name: "a", reason: "x" },{ bundleId: "a", versions: "1", name: "a", reason: "x" }, { sha256: "zz", name: "a", reason: "x" }],
      exploitable: [null, { id: "x", name: "x", from: "1.0", through: "99", fixed: "1.0", link }],
      knownSafe: [null, { url: "http://a.example/", name: "a", reason: "x", link }] }),
  ];
  const known = KNOWN_SAFE.map((e) => e.place);
  MALWARE_IPAS.push({ bundleId: "com.shipped.bad", name: "Shipped", reason: "Bad.", link }); // the app's list is empty today
  try {
    for (const h of hostile) {
      useLists(parseLists(BUNDLED));
      await fetched(h);
      bundledInForce();
      assert.equal(malwareIpa({ bundleId: "a", version: "1" }), null);
      assert.equal(malwareIpa({ sha256: SHA }), null);
      assert.equal(exposureOf("99.0"), null);
      // a file that is taken may change Recommended; the app's own Known Safe entries stay
      for (const e of KNOWN_SAFE_EXTRA) assert.ok(knownSafe(e.url), `${e.url} ${h}`);
      assert.ok(KNOWN_SAFE.every((e) => known.includes(e.place) || e.place === "own.example"), h);
    }
  } finally { MALWARE_IPAS.length = 0; }
});

test("a bad hash drops its entry only, the rest of the file is taken", async () => {
  await fetched(file("2027-01-05", { malware: [{ sha256: [SHA], name: "a", reason: "x" }, ...SAFETY.malware] }));
  assert.equal(malwareIpa({ bundleId: "com.bad.vpn", version: "2.1" }).name, "Bad VPN");
});

test("the install is refused for a fetched malware IPA", async () => {
  await readLists(); // the page's own first load, before the file under test is put in use
  await fetched(file("2027-01-05", SAFETY));
  const shown = [];
  const ok = await installSafety([{ id: "com.bad.vpn", version: "2.1", name: "Bad VPN" }], {
    alert: async (a) => { shown.push(a.title); return { index: a.cancel }; },
    mode: "sideload", ios: () => "17.4", storage: null, trusted: new Set(), summary: async () => null, machine: async () => null,
  });
  assert.equal(ok, false);
  assert.deepEqual(shown, ["Known Malware"]);
});

test("a fetched warning takes Known Safe from a source key too", async () => {
  await fetched(file("2027-01-05", { warnings: [{ host: "apt.procurs.us", reason: "Flagged.", link }] }));
  assert.equal(knownSafe("deb:https://apt.procurs.us/:1800"), null);
  assert.equal(knownSafe({ uri: "https://apt.procurs.us/" }), null);
});

test("the bundled file's entries stay when a newer file leaves them out; fetched ones can be taken back", async () => {
  const bundled = file("2027-01-01", SAFETY);
  const { state } = await fetched(file("2027-01-05", { warnings: [{ host: "other.example", reason: "x", link }] }), { bundled });
  assert.ok(sourceWarning("pirate.example") && sourceWarning("other.example"));
  assert.ok(malwareIpa({ bundleId: "com.bad.vpn", version: "2.1" }));
  assert.ok(exposureOf("26.2"));
  await fetched(file("2027-01-06"), { bundled, kept: { text: state.kept.text, asked: 0 } });
  assert.ok(sourceWarning("pirate.example"));
  assert.equal(sourceWarning("other.example"), null);
});

test("the kept copy's entries are in force on the next launch, offline", async () => {
  const l = createLists({ bundled: async () => BUNDLED, store: { get: () => ({ text: file("2027-01-05", SAFETY), asked: NOW }), put() {} }, enabled: () => false, now: () => NOW });
  l.onChange(useLists);
  await l.read();
  assert.ok(sourceWarning("pirate.example"));
  assert.ok(malwareIpa({ sha256: SHA }));
});
