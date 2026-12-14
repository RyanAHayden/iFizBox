// T182: the changes recipe's source with Countdown marked installed and one saved tweak on it, for the shot that taps the
// app page's real Mark as Not Installed button and then opens Add Tweaks:
//   node tools/smoke/open.mjs '#/changes' --mode sideload --serve tools/smoke/changes-source.json --eval-file tools/smoke/marks-tweaks-seed.js --wait 1500 --eval "location.hash='#/installed'" --wait 2000 --text Countdown --wait 1500 --shot app.png --tap 'button[aria-label="Mark as Not Installed"]' --wait 800 --edge-back --wait 1500 --eval "location.hash='#/installed/addtweaks:com.neo.countdown'" --wait 2000 --out after.png
(async () => {
  const b = await import("./backend.js"), i = await import("./core/installed.js"), t = await import("./screens/tweaks.js");
  const src = location.origin + "/fx/changes-source.json";
  await b.getBackend().addSource(src);
  const s = await i.apps();
  await s.put(i.appRecord({ id: "com.neo.countdown", name: "Countdown", version: "1.6", source: src, sourceName: "Smoke Source" }));
  await t.saveTweaks("com.neo.countdown", [{ name: "com.a.rydislike_1.2.deb", data: new Uint8Array([1, 2, 3]) }]);
  i.notifyAppsChange();
  return "ok";
})()
