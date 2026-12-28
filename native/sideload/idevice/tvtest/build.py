#!/usr/bin/env python3
"""F612b: builds the unsigned tvOS test IPA (main.c) on Linux, with no tvOS SDK: clang, ld64.lld and stubs naming
the few system symbols it uses. appletv.sign signs it for a paired Apple TV.

    native/sideload/idevice/tvtest/build.py OUT.ipa
"""
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.normpath(os.path.join(HERE, "..", "..", "..")))

import brand  # noqa: E402

APP = "TVTest"
MIN_OS = "17.0"
STUBS = {
    "libSystem": ("/usr/lib/libSystem.B.dylib", []),
    "libobjc": ("/usr/lib/libobjc.A.dylib", ["_objc_getClass", "_objc_allocateClassPair", "_objc_registerClassPair",
                                              "_class_addMethod", "_sel_registerName", "_objc_msgSend"]),
    "Foundation": ("/System/Library/Frameworks/Foundation.framework/Foundation", []),
    "UIKit": ("/System/Library/Frameworks/UIKit.framework/UIKit", ["_UIApplicationMain"]),
}


def stub(path, symbols):
    exports = "exports:\n  - targets: [ arm64-tvos ]\n    symbols: [ %s ]\n" % ", ".join(symbols) if symbols else ""
    return "--- !tapi-tbd\ntbd-version: 4\ntargets: [ arm64-tvos ]\ninstall-name: '%s'\n%s...\n" % (path, exports)


def info(bundle_id):
    return {
        "CFBundleIdentifier": bundle_id, "CFBundleExecutable": APP, "CFBundleName": APP,
        "CFBundleDisplayName": "TV Test", "CFBundlePackageType": "APPL", "CFBundleVersion": "1",
        "CFBundleShortVersionString": "1.0", "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleSupportedPlatforms": ["AppleTVOS"], "DTPlatformName": "appletvos", "MinimumOSVersion": MIN_OS,
        "UIDeviceFamily": [3], "UIRequiredDeviceCapabilities": ["arm64"],
    }


def linker():
    """The ld64.lld native/build.sh links with: LD64_LLD, else rustup's, else the one on PATH."""
    if os.environ.get("LD64_LLD"):
        return os.environ["LD64_LLD"]
    if shutil.which("rustc"):
        root = subprocess.run(["rustc", "--print", "sysroot"], capture_output=True, text=True).stdout.strip()
        lld = os.path.join(root, "lib", "rustlib", "x86_64-unknown-linux-gnu", "bin", "gcc-ld", "ld64.lld")
        if os.access(lld, os.X_OK):
            return lld
    return shutil.which("ld64.lld")


def build(out, clang, lld):
    with tempfile.TemporaryDirectory() as tmp:
        obj, exe = os.path.join(tmp, "main.o"), os.path.join(tmp, APP)
        subprocess.run([clang, "-target", "arm64-apple-tvos" + MIN_OS, "-O1", "-c",
                        os.path.join(HERE, "main.c"), "-o", obj], check=True)
        stubs = []
        for name, (path, symbols) in STUBS.items():
            stubs.append(os.path.join(tmp, name + ".tbd"))
            with open(stubs[-1], "w") as f:
                f.write(stub(path, symbols))
        # an SDK version of MIN_OS: a newer one would make tvOS demand the scene life cycle
        subprocess.run([lld, "-arch", "arm64", "-platform_version", "tvos", MIN_OS, MIN_OS,
                        "-adhoc_codesign", obj, *stubs, "-o", exe], check=True)
        app = "Payload/%s.app/" % APP
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr(app + "Info.plist", plistlib.dumps(info(brand.BRAND["BRAND_BUNDLE_ID"] + ".tvtest")))
            binary = zipfile.ZipInfo(app + APP)
            binary.external_attr = 0o100755 << 16
            with open(exe, "rb") as f:
                z.writestr(binary, f.read())


if __name__ == "__main__":
    clang, lld = shutil.which("clang"), linker()
    if len(sys.argv) != 2 or not clang or not lld:
        sys.exit(__doc__)
    build(sys.argv[1], clang, lld)
