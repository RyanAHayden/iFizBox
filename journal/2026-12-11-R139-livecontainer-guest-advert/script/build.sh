#!/usr/bin/env bash
# Builds the R137 test IPA (unsigned) into $1. Needs IOS_SDK, clang, ld64.lld.
set -euo pipefail
out=$1; sdk=${IOS_SDK:-$(ls -d $HOME/.local/share/ios-sdk/*.sdk | tail -1)}
here=$(cd "$(dirname "$0")" && pwd)
rm -rf "$out" && mkdir -p "$out/Payload/R137.app"
app=$out/Payload/R137.app
clang -target arm64-apple-ios15.0 -isysroot "$sdk" -fobjc-arc -O2 -fuse-ld=lld --ld-path="$(command -v ld64.lld)" -mlinker-version=705 -Wl,-headerpad,0x1000 ${LDEXTRA:-} -framework UIKit -framework Foundation -framework CoreGraphics -o "$app/R137" "$here/advert_guest.m"
python3 -I - "$app/Info.plist" <<'PY'
import plistlib, sys
plistlib.dump({"CFBundleIdentifier": "com.r137probe.advert", "CFBundleExecutable": "R137", "CFBundleName": "R137", "CFBundleDisplayName": "R137",
 "CFBundlePackageType": "APPL", "CFBundleShortVersionString": "1.0", "CFBundleVersion": "1", "CFBundleInfoDictionaryVersion": "6.0",
 "CFBundleSupportedPlatforms": ["iPhoneOS"], "MinimumOSVersion": "15.0", "LSRequiresIPhoneOS": True, "UIDeviceFamily": [1], "UILaunchScreen": {},
 "UIRequiredDeviceCapabilities": ["arm64"], "NSBonjourServices": ["_remotepairing-pairable-host._tcp"],
 "NSLocalNetworkUsageDescription": "R137 test",
 "UIApplicationSceneManifest": {"UIApplicationSupportsMultipleScenes": False, "UISceneConfigurations": {}}}, open(sys.argv[1], "wb"))
PY
(cd "$out" && { [ -n "${NOSIGN:-}" ] || "${ZSIGN:-$HOME/.local/share/ifizbox-rig/zsign}" -q -a Payload/R137.app >/dev/null; }; rm -f ../r137.ipa; zip -qr ../r137.ipa Payload)
echo "$out/../r137.ipa"
