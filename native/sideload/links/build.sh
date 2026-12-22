#!/usr/bin/env bash
# F600a: the Safari web extension into the sideload app: <app>/PlugIns/iFizBoxLinks.appex, arm64, iOS 15+.
# native/build.sh calls this from bundle() for the IPA only (re-signed apps' links are the sideload build's problem):
#
#   sideload/links/build.sh <iFizBox.app dir>
#   env: SWIFTC SDK RD LLD OUT VERSION BUILD BRAND_NAME [LDID] [RCODESIGN] (as share/build.sh)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 1 ] || { sed -n '2,6p' "$0" >&2; exit 2; }
app=$1
native=$(dirname "$(dirname "$here")")
: "${SWIFTC:?}" "${SDK:?}" "${RD:?}" "${LLD:?}" "${OUT:?}" "${VERSION:?}" "${BUILD:?}" "${BRAND_NAME:?}"
min=15.0 target=arm64-apple-ios15.0
obj=$OUT/links
exe=${BRAND_NAME}Links
appex=$app/PlugIns/$exe.appex
mkdir -p "$obj" "$appex"

if [ ! -f "$obj/$exe" ] || [ "$here/Extension/SafariWebExtensionHandler.swift" -nt "$obj/$exe" ]; then
  "$SWIFTC" -parse-as-library -O -wmo -swift-version 5 -runtime-compatibility-version none -application-extension \
    -target "$target" -sdk "$SDK" -resource-dir "$RD" -I "$RD/shims" -module-cache-path "$OUT/modules" \
    -Xcc -Wno-nullability-completeness -Xcc -Wno-nullability-inferred-on-nested-type \
    -module-name "$exe" -c "$here/Extension/SafariWebExtensionHandler.swift" -o "$obj/$exe.o"
  clang -target "$target" -isysroot "$SDK" -O2 -c "$native/Sources/availability.c" -o "$obj/availability.o"
  # A Safari web extension starts in Foundation's NSExtensionMain, as Xcode links it.
  clang -target "$target" -isysroot "$SDK" -fuse-ld=lld --ld-path="$LLD" -fapplication-extension "$obj/$exe.o" \
    "$obj/availability.o" -L "$SDK/usr/lib/swift" -Wl,-rpath,/usr/lib/swift -Wl,-dead_strip -Wl,-adhoc_codesign \
    -Wl,-e,_NSExtensionMain -framework Foundation -framework Security -o "$obj/$exe"
fi
cp "$obj/$exe" "$appex/$exe"
sed -e "s/@VERSION@/$VERSION/" -e "s/@BUILD@/$BUILD/" -e "s/@MIN@/$min/" -e "s/\$(BRAND_NAME)/$BRAND_NAME/g" "$here/Info.plist" > "$appex/Info.plist"
# The web half beside the executable (no tests); the manifest's icons are this build's app icon.
sed -e "s/@VERSION@/$VERSION/" -e "s/\$(BRAND_NAME)/$BRAND_NAME/g" "$here/Resources/manifest.json" > "$appex/manifest.json"
for f in rules.js banner.js content.js background.js; do cp "$here/Resources/$f" "$appex/$f"; done
for x in @2x @3x; do cp "$app/AppIcon60x60$x.png" "$appex/"; done

ents=$here/entitlements.plist
if [ -n "${LDID:-}" ]; then
  "$LDID" -S"$ents" "$appex/$exe"
elif [ -n "${RCODESIGN:-}" ]; then
  "$RCODESIGN" sign --entitlements-xml-file "$ents" "$appex/$exe" >/dev/null 2>"$obj/rcodesign.log" ||
    { cat "$obj/rcodesign.log" >&2; exit 1; }
else
  echo "links: WARNING no ldid or rcodesign; $exe.appex is ad hoc signed without entitlements" >&2
fi
