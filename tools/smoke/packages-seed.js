// F572: a fixture for the jailbreak app's package pages in the fake bridge: a flat apt source ("deb <origin>/fx/ ./")
// whose Packages carry Icon: fields (file:/// ones the shell would read, answered by icon.file with drawn PNGs), and a
// dpkg status file with two installed packages, one with an Icon of its own. Wish List holds two source packages.
//   node tools/smoke/open.mjs '#/installed' --eval-file tools/smoke/packages-seed.js --wait 1500 --eval "location.hash='#/wishlist'" --wait 1500 --out wishlist.png
// Run it first; it wraps the bridge's call (apt.sources, apt.list, apt.dpkgStatus, icon.file) and fills the wish list.
(() => {
  const n = window.ifizboxNative, was = n.call;
  const base = location.origin + "/fx/";
  const png = (color, letter) => {
    const c = document.createElement("canvas"); c.width = c.height = 120;
    const x = c.getContext("2d"); x.fillStyle = color; x.fillRect(0, 0, 120, 120);
    x.fillStyle = "#fff"; x.font = "bold 80px sans-serif"; x.textAlign = "center"; x.fillText(letter, 60, 90);
    return c.toDataURL("image/png").split(",")[1];
  };
  const icons = { "file:///Applications/Alpha.app/icon.png": png("#d33", "A"), "file:///Applications/Beta.app/icon.png": png("#38c", "B"),
    "file:///Applications/Gamma.app/icon.png": png("#3a5", "G") };
  const stanza = (id, name, icon, installed) => `Package: ${id}\nName: ${name}\nVersion: 1.0\nArchitecture: iphoneos-arm64\nSection: Tweaks\nDescription: ${name} test package\n` +
    (icon ? `Icon: ${icon}\n` : "") + (installed ? "Status: install ok installed\nMaintainer: Test\n" : "Filename: debs/x.deb\nSize: 100\nMD5sum: 00\n") + "\n";
  const packages = stanza("com.test.alpha", "Alpha", "file:///Applications/Alpha.app/icon.png") + stanza("com.test.beta", "Beta", "file:///Applications/Beta.app/icon.png") + stanza("com.test.plain", "Plain Tweak", "");
  const status = stanza("com.test.gamma", "Gamma", "file:///Applications/Gamma.app/icon.png", true) + stanza("com.test.delta", "Delta", "", true);
  const names = new Map();
  const put = (url, text) => names.set(url, text);
  put("Packages", packages); put("Release", "Origin: Fixture\nLabel: Fixture\nSuite: stable\nCodename: ./\nArchitectures: iphoneos-arm64\n");
  const fileName = (u) => u.replace(/^https?:\/\//, "").replace(/\//g, "_");
  n.call = async (m, p) => {
    if (m === "apt.sources") return [{ path: "/var/jb/etc/apt/sources.list.d/fixture.list", text: `deb ${base} ./\n` }];
    if (m === "apt.list") {
      for (const f of ["Packages", "Release"]) if (p.name === fileName(base) + "._" + f || p.name === fileName(base) + f) return names.get(f);
      return null;
    }
    if (m === "apt.dpkgStatus") return status;
    if (m === "helper.run") return { code: 0, stdout: "", stderr: "" };
    if (m === "icon.file") return icons[p.url] ? { type: "image/png", body: icons[p.url] } : null;
    return was(m, p);
  };
  n.dpkgStatus = async () => status; // what catalog.js and Installed read (the shell offers it in the app)
  localStorage.setItem("ifizbox.wishlist", JSON.stringify(["com.test.alpha", "com.test.plain"]));
  return "seeded";
})()
