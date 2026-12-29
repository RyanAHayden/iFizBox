"""The concept page's sample data: what the app finds on its fake phone (tools/concept/shell.js).

Everything comes from fixtures already in the repo, so the page needs no network and no device:

- the jailbreak app's apt state: native/fake/fixture's sources.list.d and dpkg status (the node tests' fake phone),
  plus Chariz; each repo's Release and Packages come from native/fake/fixture/remote and web/app/core/fixtures;
- AltStore sources: web/app/core/fixtures/sources/*.json at the URLs of the real sources they were taken from,
  and the site's own source (web/app/source.json) at /repo/source.json.

A source the sample hasn't got answers a made-up empty one (shell.js netAnswer), named after lists.json's
entry when it has one, so adding a recommended source in a concept works.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "native/fake/fixture"
SRC = ROOT / "web/app/core/fixtures/sources"


def _text(p):
    return Path(p).read_text(encoding="utf-8")


# URL -> fixture file (relative to the repo)
ALTSTORE = {
    "https://apps.altstore.io/": SRC / "altstore-classic.json",
    "https://raw.githubusercontent.com/claration/Feather/refs/heads/main/app-repo.json": SRC / "feather.json",
    "https://github.com/LiveContainer/LiveContainer/releases/download/1.0/apps.json": SRC / "livecontainer.json",
    "https://community-apps.sidestore.io/sidecommunity.json": SRC / "sidestore-community.json",
    "https://stikdebug.xyz/index.json": SRC / "stikstore.json",
    "https://alt.getutm.app": SRC / "trollapps-utm.json",
}

APT = {
    "https://apt.procurs.us/dists/1800/Release": FIX / "remote/lists/apt.procurs.us_dists_1800_Release",
    "https://apt.procurs.us/dists/1800/main/binary-iphoneos-arm64/Packages":
        FIX / "remote/lists/apt.procurs.us_dists_1800_main_binary-iphoneos-arm64_Packages",
    "https://havoc.app/Release": FIX / "remote/lists/havoc.app_._InRelease",
    "https://havoc.app/Packages": FIX / "remote/lists/havoc.app_._Packages",
    "https://repo.chariz.com/Release": SRC / "apt-flat-Release",
    "https://repo.chariz.com/Packages": SRC / "apt-flat-Packages",
}

# Installed tweaks with a newer version in the sample's Chariz repo, so Changes has enough updates to scroll (its
# fixtures hold only one or two). Sample only: the shared fixtures stay as the node tests expect them.
UPDATE_NAMES = ["Aurora", "Velvet", "Ember", "Halo", "Mosaic", "Quill", "Tidal", "Vesper", "Willow", "Zephyr", "Alder", "Basalt", "Cinder", "Dune", "Fable", "Gale"]


def _update_id(i):
    return "concept.sample.update%d" % (i + 1)


def _extra_status():
    return "".join(
        "\nPackage: %s\nStatus: install ok installed\nSection: Tweaks\nInstalled-Size: 100\n"
        "Maintainer: Sample Dev <dev@example.com>\nArchitecture: iphoneos-arm64\nVersion: 1.0\nName: %s\n"
        "Description: a sample tweak with an update\n" % (_update_id(i), n) for i, n in enumerate(UPDATE_NAMES))


def _extra_packages():
    return "".join(
        "\nPackage: %s\nVersion: 1.%d\nArchitecture: iphoneos-arm64\nSection: Tweaks\nMaintainer: Sample Dev <dev@example.com>\n"
        "Installed-Size: 100\nName: %s\nDescription: a sample tweak with an update\nFilename: debs/%s_1.%d_iphoneos-arm64.deb\n"
        "Size: 1000\nMD5sum: 00000000000000000000000000000000\n" % (_update_id(i), i + 1, n, _update_id(i), i + 1)
        for i, n in enumerate(UPDATE_NAMES))


CHARIZ_LIST = "# Chariz, flat\ndeb https://repo.chariz.com/ ./\n"


def net(app_dir):
    """URL -> {type, text} for the shell's net.fetch and the site's /api/fetch."""
    out = {}
    for url, p in ALTSTORE.items():
        out[url] = {"type": "application/json", "text": _text(p)}
    for url, p in APT.items():
        out[url] = {"type": "text/plain", "text": _text(p)}
    flat = "https://repo.chariz.com/Packages"
    out[flat]["text"] = out[flat]["text"].rstrip("\n") + "\n" + _extra_packages()
    own = Path(app_dir) / "source.json"
    dom = re.search(r'export const DOMAIN = "([^"]+)"', (Path(app_dir) / "brand.js").read_text(encoding="utf-8"))
    if own.exists() and dom:
        out[f"https://{dom.group(1)}/repo/source.json"] = {"type": "application/json", "text": own.read_text(encoding="utf-8")}
    return out


def apt():
    """{sources: [{path, text}], status: text} as the shell's apt.sources and apt.dpkgStatus answer them."""
    d = FIX / "prefix/etc/apt/sources.list.d"
    sources = [{"path": "/var/jb/etc/apt/sources.list.d/" + p.name, "text": _text(p)}
               for p in sorted(d.iterdir()) if p.suffix in (".list", ".sources")]
    sources.append({"path": "/var/jb/etc/apt/sources.list.d/chariz.list", "text": CHARIZ_LIST})
    return {"sources": sources, "status": _text(FIX / "prefix/var/lib/dpkg/status").rstrip("\n") + "\n" + _extra_status()}


def names(app_dir):
    """lists.json's recommended sources: URL -> {name, jailbreak}, for the made-up answers."""
    path = Path(app_dir) / "lists.json"
    if not path.exists():
        return {}
    listed = json.loads(path.read_text(encoding="utf-8"))["recommended"]
    return {e["url"]: {"name": e["name"], "jailbreak": bool(e.get("jailbreak"))} for e in listed}


if __name__ == "__main__":
    print(json.dumps({"net": sorted(net(ROOT / "web/app")), "apt": [s["path"] for s in apt()["sources"]]}, indent=1))
