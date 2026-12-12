#!/bin/sh
# Build a concept as a simulator build: the Lite IPA of a scratch worktree (its web/app with the change), copied to
# OUT (default: concept.ipa beside the worktree's native/build). Prints the IPA's path.
#   tools/concept/sim-build.sh WORKTREE [OUT]
# Then install it with tools/ui-sim.sh (.claude/skills/concept/SKILL.md).
set -eu
wt=${1:?usage: sim-build.sh WORKTREE [OUT]}
out=${2:-$wt/native/build/concept.ipa}
SWIFT_TOOLCHAIN=${SWIFT_TOOLCHAIN:-$HOME/.local/share/swift/swift-6.4.2-RELEASE-ubuntu24.04}
IOS_SDK=${IOS_SDK:-$HOME/.local/share/ios-sdk/iPhoneOS27.1.sdk}
export SWIFT_TOOLCHAIN IOS_SDK
mkdir -p "$wt/native/build"
"$wt/native/build.sh" ipa >"$wt/native/build/concept-build.log" 2>&1 || { tail -8 "$wt/native/build/concept-build.log" >&2; exit 1; }
ipa=$(ls -t "$wt"/native/build/*.ipa | grep -v 'concept\.ipa$' | head -1)
[ "$ipa" = "$out" ] || cp "$ipa" "$out"
echo "$out"
