"""Print "VERSION BUILD" of an iFizBox package: an .ipa (the app's Info.plist), a .deb (its control file) or an
installed .app folder / Info.plist. Used by tools/install-build.sh. Exit 1 when it can't read one."""
import io
import plistlib
import re
import sys
import tarfile
import zipfile
from pathlib import Path


def from_plist(data):
    p = plistlib.loads(data)
    return p["CFBundleShortVersionString"], p["CFBundleVersion"]


def from_ipa(path):
    with zipfile.ZipFile(path) as z:
        for n in z.namelist():
            if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", n):
                return from_plist(z.read(n))
    raise ValueError("no app Info.plist in the IPA")


def from_deb(path):
    data = Path(path).read_bytes()
    if data[:8] != b"!<arch>\n":
        raise ValueError("not a .deb")
    pos = 8
    while pos + 60 <= len(data):
        name = data[pos:pos + 16].decode().strip()
        size = int(data[pos + 48:pos + 58])
        body = data[pos + 60:pos + 60 + size]
        if name.startswith("control.tar"):
            with tarfile.open(fileobj=io.BytesIO(body)) as t:
                for m in t.getmembers():
                    if m.name.lstrip("./") == "control":
                        text = t.extractfile(m).read().decode()
                        v = re.search(r"^Version:\s*(\S+)", text, re.M).group(1)
                        ver, _, build = v.partition("-")
                        return ver, build or "?"
        pos += 60 + size + (size & 1)
    raise ValueError("no control file in the .deb")


def version_of(path):
    p = Path(path)
    if p.is_dir():
        p = p / "Info.plist"
    if p.suffix == ".plist":
        return from_plist(p.read_bytes())
    if p.suffix == ".deb":
        return from_deb(p)
    return from_ipa(p)


if __name__ == "__main__":
    try:
        print(*version_of(sys.argv[1]))
    except Exception as e:  # noqa: BLE001 - any unreadable package is the same answer
        print(f"can't read the version of {sys.argv[1]}: {e}", file=sys.stderr)
        sys.exit(1)
