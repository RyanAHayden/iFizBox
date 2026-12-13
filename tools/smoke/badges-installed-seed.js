// B656: the changes recipe's installed apps (changes-seed.js) with the App Store's genre for two of them, so the
// Installed list's package rows (.pkg-badge) get a category badge. Run this, then changes-seed.js's work is done here too:
//   node tools/smoke/open.mjs '#/changes' --mode sideload --serve tools/smoke/changes-source.json --eval-file tools/smoke/badges-installed-seed.js --wait 1500 --eval "location.hash='#/sources'" --wait 500 --eval "location.hash='#/installed'" --wait 2500 --out installed.png
(async () => {
  const n = window.ifizboxNative, was = n.call;
  const genres = { "com.neo.countdown": "Games", "org.ppsspp.ppsspp": "Social Networking" };
  const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
  n.call = async (m, p) => {
    if (m === "net.fetch" && /itunes\.apple\.com\/lookup|applookup-batch/.test(p.url)) {
      const results = Object.entries(genres).map(([id, g]) => ({ bundleId: id, trackName: id, version: "1", primaryGenreName: g }));
      return { status: 200, headers: {}, body: b64(JSON.stringify({ resultCount: results.length, results })) };
    }
    return was(m, p);
  };
  const b = await import("./backend.js"), i = await import("./core/installed.js");
  await b.getBackend().addSource(location.origin + "/fx/changes-source.json");
  const s = await i.apps();
  for (const [id, name, version] of [["com.neo.countdown", "Countdown", "1.6"], ["org.ppsspp.ppsspp", "PPSSPP", "1.13.2"], ["com.stik.stikdebug", "StikDebug", "1.0"]]) await s.put(i.appRecord({ id, name, version, source: location.origin + "/fx/changes-source.json", sourceName: "Smoke Source" }));
  i.notifyAppsChange();
  return "ok";
})()
