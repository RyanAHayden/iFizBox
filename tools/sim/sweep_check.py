#!/usr/bin/env python3
"""Layout checks on one simulator screenshot, for tools/sim-sweep.sh (Pillow, a local tool: the gate never runs it).

  sweep_check.py IMAGE PRESET [--fault overflow|notch|homebar]

Prints one line per fault found ("overflow: ...", "notch: ...", "homebar: ...") and nothing for a clean page; exit 0
either way. --fault paints that fault into IMAGE first (the self-check: a forced fault must show as flagged).

What it can see from pixels alone (the simulator's shots draw no Dynamic Island or home indicator):
  overflow  content running into the right edge: in the page's body rows the outermost pixel columns of the right
            side differ from the left side's (a page wider than the screen is cut off there)
            on an iPad the app is an iPhone window in the middle of the screen: only that window is looked at
  notch     the status bar zone's middle (where the notch or island sits) is not one flat colour: content under it
  homebar   the home indicator's strip at the bottom is not one flat colour: content under it
"""
import sys
from PIL import Image, ImageDraw

# preset -> (scale, top inset pt, bottom inset pt); a 0 top inset skips the notch check (iPad: no notch or island)
INSETS = {"iphone": (3, 59, 34), "ipad": (2, 0, 20)}


def insets(preset):
    return INSETS["ipad" if preset.startswith("ipad") else "iphone"]


def far(a, b, tol=40):
    return max(abs(x - y) for x, y in zip(a[:3], b[:3])) > tol


def flat(img, box, ref, tol=40):
    """The share of pixels in box (sampled) that differ from ref."""
    x0, y0, x1, y1 = box
    bad = n = 0
    for y in range(y0, y1, 3):
        for x in range(x0, x1, 3):
            n += 1
            bad += far(img.getpixel((x, y)), ref, tol)
    return bad / max(n, 1)


def paint(img, preset, fault):
    scale, top, bottom = insets(preset)
    w, h = img.size
    d = ImageDraw.Draw(img)
    if fault == "overflow":  # a page wider than the screen: striped content cut at the right edge
        for y in range(top * scale + 200, h - bottom * scale - 300, 40):
            d.rectangle([w - 60, y, w - 1, y + 20], fill=(255, 0, 255))
    elif fault == "notch":
        d.rectangle([int(w * .4), 10, int(w * .6), max(top * scale - 20, 40)], fill=(255, 0, 255))
    elif fault == "homebar":
        d.rectangle([int(w * .35), h - 40, int(w * .65), h - 10], fill=(255, 0, 255))


def check(img, preset):
    scale, top, bottom = insets(preset)
    w, h = img.size
    found = []
    img, boxed = window(img)
    if boxed:
        w, h = img.size
        top = 0  # no notch zone to check inside a phone window on an iPad
    # overflow: body rows between the top zone and the bottom bar; the right edge strip against the left one
    y0, y1 = max(top * scale, 120) + 200, h - max(bottom * scale, 40) - 300
    rows = diff = 0
    for y in range(y0, y1, 4):
        rows += 1
        left = img.getpixel((1, y))
        right = img.getpixel((w - 2, y))
        diff += far(left, right, 60)
    if rows and diff / rows > 0.08:
        found.append(f"overflow: {diff} of {rows} sampled rows differ at the right edge (content cut off sideways)")
    if top:
        ref = img.getpixel((2, 2))
        share = flat(img, (int(w * .35), 0, int(w * .65), top * scale - 10), ref)
        if share > 0.01:
            found.append(f"notch: {share:.0%} of the notch zone is not the bar colour (content under the notch or island)")
    ref = img.getpixel((int(w * .15), h - 3))
    share = flat(img, (int(w * .3), h - bottom * scale // 2, int(w * .7), h), ref)
    if share > 0.01:
        found.append(f"homebar: {share:.0%} of the home indicator zone is not the bar colour (content under the home bar)")
    return found


def alert_tap(snapshot, image):
    """"x y" in screenshot pixels of the button that clears an alert in `x86sim snapshot` text (Open of "Open in
    ...?", Allow of the notifications prompt), or "" when none shows."""
    import re
    text = open(snapshot).read()
    head = re.search(r"(\d+)x\d+ pt", text)
    if not head:
        return ""
    scale = Image.open(image).size[0] / int(head.group(1))
    for want in ("Open", "Allow"):
        m = re.search(r'^@e\d+ button "%s".*?\((\d+),(\d+)\)\s*$' % want, text, re.M)
        if m:
            return f"{round(int(m.group(1)) * scale)} {round(int(m.group(2)) * scale)}"
    return ""


def window(img):
    """The app's own window: an iPhone-only app on an iPad sits in a phone-sized black-topped window in the middle
    of the screen; the checks look only inside it. Returns the cropped image, and whether it was cropped."""
    w, h = img.size
    y = 80  # below the window's rounded top corners, still inside its black status bar
    if max(img.getpixel((2, y))) < 12 or max(img.getpixel((w - 3, y))) < 12:  # the bar reaches both screen edges
        return img, False
    runs, cur = [], []
    for x in range(w):
        if max(img.getpixel((x, y))) < 12:
            cur.append(x)
        else:
            runs.append(cur); cur = []
    runs.append(cur)
    xs = max(runs, key=len)
    if len(xs) < w * 0.3 or len(xs) > w * 0.9:  # no black bar, or the bar spans the screen: not a letterboxed window
        return img, False
    x0, x1 = xs[0], xs[-1]
    return img.crop((x0 + 3, 0, x1 - 2, h)), True


def main(argv):
    args = argv[1:]
    if args[:1] == ["--alert-tap"]:
        print(alert_tap(args[1], args[2]))
        return 0
    fault = None
    if "--fault" in args:
        i = args.index("--fault")
        fault = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2 or fault not in (None, "overflow", "notch", "homebar"):
        print(__doc__, file=sys.stderr)
        return 2
    path, preset = args
    img = Image.open(path).convert("RGB")
    if fault:
        img = window(img)[0]
        paint(img, preset, fault)
        img.save(path)
    for line in check(img, preset):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
