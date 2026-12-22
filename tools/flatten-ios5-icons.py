#!/usr/bin/env python3
"""B706: WebKit draws an SVG <img> whose art uses an SVG <filter> (blur shadows, glows) at 1x and stretches it, so the
corner badge looked blurry on 3x phones (Safari/WKWebView only; the unfiltered parts are sharp). The source SVGs that
use a filter live in tools/ios5-icons-src/; this renders each to a 256 px picture (rsvg-convert, which does filters at
the output size) and writes web/app/icons/sections/ios5/<name>.svg as a 64x64 SVG holding that picture, which WebKit
draws at the device's resolution. Run it again after editing a source. Needs rsvg-convert.
"""
import base64
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "ios5-icons-src"
OUT = ROOT / "web" / "app" / "icons" / "sections" / "ios5"
SIZE = 256


def flatten(src: pathlib.Path) -> str:
    png = subprocess.run(
        ["rsvg-convert", "-w", str(SIZE), "-h", str(SIZE), "-f", "png", str(src)],
        check=True, capture_output=True).stdout
    b64 = base64.b64encode(png).decode()
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64" '
            f'width="64" height="64"><image width="64" height="64" xlink:href="data:image/png;base64,{b64}"/></svg>\n')


def main() -> int:
    n = 0
    for src in sorted(SRC.glob("*.svg")):
        (OUT / src.name).write_text(flatten(src))
        n += 1
    print(f"flattened {n} icons")
    return 0


if __name__ == "__main__":
    sys.exit(main())
