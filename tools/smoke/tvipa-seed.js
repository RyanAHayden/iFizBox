// B773: fixtures for a tvOS IPA in My IPAs: library.list with one tvOS and one iPhone IPA (as the shell lists them), by
// wrapping the fake bridge's call. Run with --eval-file before the route is opened:
//   node tools/smoke/open.mjs '#/installed' --mode sideload --eval-file tools/smoke/tvipa-seed.js --wait 500 --eval "location.hash='#/installed/myipas/ipa%3AStremio.ipa'" --wait 2500 --out tv.png
(() => {
  const n = window.ifizboxNative, was = n.call;
  const ipas = [
    { file: "Stremio.ipa", name: "Stremio", bundleId: "com.example.stremio", version: "2.1", size: 60000000, minimumOS: "17.0", platform: "tvos" },
    { file: "Long.ipa", name: "A Very Long Apple TV Player Name Indeed", bundleId: "com.example.long", version: "8.5.11", size: 90000000, platform: "tvos" },
    { file: "Phone.ipa", name: "Phone App", bundleId: "com.example.phone", version: "1.0", size: 5000000, minimumOS: "15.0" },
  ];
  const answers = { "library.list": { ipas, identity: true }, "appletv.list": { tvs: [] } }; // no Apple TV paired
  n.call = async (m, p) => answers[m] ?? was(m, p);
  return "seeded";
})()
