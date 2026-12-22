#!/usr/bin/env python3
"""Fail when two Swift files built into the same swiftc module share a file name.

swiftc refuses duplicate file names in one module ("filename ... used twice"), but only in the slow native
build. The source globs are read from the module's `-c ... -o` line in build.sh, so this stays in step.
Usage: python3 native/test_swift_names.py [build.sh]
"""
import glob
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def module_globs(script):
    text = open(script).read().replace("\\\n", " ")
    m = re.search(r"-module-name\s+\S+\s+-c\s+(.*?)\s+-o\s", text)
    if not m:
        raise SystemExit("test_swift_names: no '-module-name ... -c <globs> -o' line in " + script)
    return [g for g in m.group(1).split() if g.endswith(".swift")]


def duplicates(root, globs):
    seen = {}
    for g in globs:
        for path in sorted(glob.glob(os.path.join(root, g))):
            seen.setdefault(os.path.basename(path), []).append(os.path.relpath(path, root))
    return {n: p for n, p in seen.items() if len(p) > 1}


def main():
    script = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "build.sh")
    root = os.path.dirname(os.path.abspath(script))
    globs = module_globs(script)
    dups = duplicates(root, globs)
    for name, paths in sorted(dups.items()):
        print(f"FAIL: {name} is in one swiftc module twice: {', '.join(paths)}")
    if dups:
        return 1
    print(f"ok: {len(globs)} source globs, no duplicate Swift file names")
    return 0


if __name__ == "__main__":
    sys.exit(main())
