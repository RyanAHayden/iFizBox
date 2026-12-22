// B708: a Tweak Source whose every tweak is old (Hide Old on by default in Lite): the Sources badge shows 0, so the
// Empty Sources prompt must offer it. Flat repo at /fx/ (its Packages file is served as /fx/oldtweaks-Packages).
//   node tools/smoke/open.mjs '#/sources' --mode sideload --serve tools/smoke/oldtweaks-Packages --eval-file tools/smoke/oldtweaks-seed.js --wait 4000 --out sources.png
(async () => {
  const b = await import("./backend.js");
  await b.getBackend().addSource(location.origin + "/fx/");
  return "ok";
})()
