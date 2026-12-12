// F559: fixtures for the corner category badge shots (F556): two IPAs in the library (library.list) and the App Store's
// answer for them (the itunes batch lookup, with a genre), by wrapping the fake bridge's call. Run with --eval-file
// before the route is opened:
//   node tools/smoke/open.mjs '#/installed' --mode sideload --eval-file tools/smoke/badges-seed.js --wait 500 --eval "location.hash='#/installed/myipas'" --wait 2500 --out installed.png
(() => {
  const n = window.ifizboxNative, was = n.call;
  const ipas = [
    { file: "Facebook.ipa", name: "Facebook", bundleId: "com.facebook.Facebook", version: "450.0", size: 120000000 },
    { file: "OpenTennis.ipa", name: "OpenTennis Games", bundleId: "com.example.opentennis", version: "1.2", size: 30000000 },
    { file: "Plain.ipa", name: "Plain Notes", bundleId: "com.example.plainnotes", version: "2.0", size: 5000000 },
  ];
  const genres = { "com.facebook.facebook": "Social Networking", "com.example.opentennis": "Games" };
  const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
  n.call = async (m, p) => {
    if (m === "library.list") return { ipas, identity: false };
    if (m === "net.fetch" && /itunes\.apple\.com\/lookup|applookup-batch/.test(p.url)) {
      const results = Object.entries(genres).map(([id, g]) => ({ bundleId: id, trackName: id, version: "1", primaryGenreName: g }));
      return { status: 200, headers: {}, body: b64(JSON.stringify({ resultCount: results.length, results })) };
    }
    return was(m, p);
  };
  return "seeded";
})()
