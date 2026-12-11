#!/bin/sh
# Install a chosen iFizBox build on a test device (the Tools page's "Install latest release" / "Install main" buttons).
#   tools/install-build.sh DEVICE release   the latest GitHub release's asset (gh release download)
#   tools/install-build.sh DEVICE main      origin/main, built in a scratch worktree (native/build.sh, the build
#                                           tools/check.sh makes)
#   tools/install-build.sh sim ensure       main, but only when the simulator has no iFizBox or an older build
#   tools/install-build.sh sim installed    the version on the simulator ("none" when missing)
# DEVICE: sim (iOS Simulator, the Lite IPA), 15 (iPhone 15 Pro, the Lite IPA), 7 (iPhone 7, the .deb).
# The install runs under the device's UI lock as USER and prints "installed iFizBox VERSION (BUILD) on DEVICE";
# exit 75 when someone else holds the device. Scratch files: .runner/install/ of the main checkout.
# Setting: IFIZBOX_UI_SIM / _15 / _7 (the device scripts), IFIZBOX_INSTALL_DIR, IFIZBOX_7_HOST (tests).
#   tools/install-build.sh --bg DEVICE release|main   the same in the background (the Tools page cuts a button off
#                                           at 30 s): returns at once; the result is in .runner/install/DEVICE.log and
#                                           goes to `agent-runner notify`
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
usage() { sed -n '2,15p' "$0" >&2; exit 2; }
if [ "${1:-}" = --bg ]; then
  shift; [ $# -eq 2 ] || usage
  log=${IFIZBOX_INSTALL_DIR:-$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")/.runner/install}
  mkdir -p "$log"; log=$log/$1.log
  setsid nohup sh -c '
    sh "$1" "$2" "$3" >"$4" 2>&1; rc=$?
    line=$(tail -n1 "$4")
    if [ $rc = 0 ]; then msg=$line; else msg="install of $3 on $2 failed ($rc): $line"; fi
    echo "$msg" >>"$4"
    [ "$3$rc" = ensure0 ] || "${IFIZBOX_NOTIFY:-agent-runner}" notify "$msg" >/dev/null 2>&1 || true
  ' sh "$0" "$1" "$2" "$log" >/dev/null 2>&1 </dev/null &
  echo "installing $2 on $1 in the background (log: $log)"
  exit 0
fi
[ $# -eq 2 ] || usage
device=$1 what=$2
case $device in sim|15|7) ;; *) usage ;; esac
case $what in release|main|ensure|installed) ;; *) usage ;; esac
[ "$what" != ensure ] || [ "$device" = sim ] || usage
[ "$what" != installed ] || [ "$device" = sim ] || usage

main=$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")
work=${IFIZBOX_INSTALL_DIR:-$main/.runner/install}
host=${IFIZBOX_7_HOST:-7}
case $device in
  sim) ui=${IFIZBOX_UI_SIM:-$here/tools/ui-sim.sh} ipa=1 ;;
  15) ui=${IFIZBOX_UI_15:-$here/tools/ui-15.sh} ipa=1 ;;
  7) ui=${IFIZBOX_UI_7:-$here/tools/ui-7.sh} ipa=0 ;;
esac
if [ $ipa = 1 ]; then asset=iFizBox.ipa; else asset=iFizBox.deb; fi
mkdir -p "$work"
ver() { python3 -I "$here/tools/install_version.py" "$1"; }

# sim_installed: "VERSION BUILD" of the app on the simulator's disk (readable while it is shut down), or nothing
sim_installed() {
  for app in "${IFIZBOX_SIM_VAR:-$HOME/.local/share/x86sim/var}"/device-*-"${IFIZBOX_SIM_DEVICE:-ifizbox}"/data/Containers/Bundle/Application/*/iFizBox.app; do
    [ -f "$app/Info.plist" ] && { ver "$app" 2>/dev/null; return; }
  done
  return 1
}

if [ "$what" = installed ]; then
  sim_installed || echo none
  exit 0
fi

# main_build: build origin/main in a scratch worktree; prints the package's path
main_build() {
  git -C "$main" fetch -q origin main || echo "fetch failed: building the origin/main this clone has" >&2
  src=$work/src
  git -C "$main" worktree remove --force "$src" 2>/dev/null || true
  rm -rf "$src"
  git -C "$main" worktree add -q --detach "$src" origin/main
  kind=ipa; [ $ipa = 1 ] || kind=deb
  ( cd "$src/native" &&
    SWIFT_TOOLCHAIN=${SWIFT_TOOLCHAIN:-$HOME/.local/share/swift/swift-6.4.2-RELEASE-ubuntu24.04} \
    IOS_SDK=${IOS_SDK:-$HOME/.local/share/ios-sdk/iPhoneOS27.1.sdk} \
      ./build.sh "$kind" ) >"$work/build.log" 2>&1 ||
    { tail -5 "$work/build.log" >&2; git -C "$main" worktree remove --force "$src" 2>/dev/null || true; echo "the build of origin/main failed (log: $work/build.log)" >&2; return 1; }
  cp "$src/native/build/$asset" "$work/main-$asset"
  git -C "$main" worktree remove --force "$src" 2>/dev/null || true
  echo "$work/main-$asset"
}

if [ "$what" = ensure ]; then
  git -C "$main" fetch -q origin main 2>/dev/null || true
  want=$(git -C "$main" rev-list --count origin/main)
  have=$(sim_installed || true)
  if [ -n "$have" ] && [ "${have#* }" -ge "$want" ] 2>/dev/null; then echo "iFizBox $have is current"; exit 0; fi
  what=main
fi

case $what in
  release)
    rm -f "$work/release-$asset"; mkdir -p "$work/rel"; rm -f "$work/rel/$asset"
    gh release download --repo RyanAHayden/iFizBox --pattern "$asset" --dir "$work/rel" --clobber >&2 ||
      { echo "couldn't download the latest release's $asset (gh release download)" >&2; exit 1; }
    pkg=$work/release-$asset; mv "$work/rel/$asset" "$pkg" ;;
  main) pkg=$(main_build) ;;
esac
set -- $(ver "$pkg") || exit 1
want_v=$1 want_b=$2

sh "$ui" lock USER >/dev/null 2>&1 || { echo "the device is in use: $(sh "$ui" state | head -n1)" >&2; exit 75; }
trap 'IFIZBOX_UI_TIDY=0 sh "$ui" unlock USER >/dev/null 2>&1 || true' EXIT
case $device in
  sim)
    on=$(IFIZBOX_SIM_DEVICE=${IFIZBOX_SIM_DEVICE:-ifizbox} "${IFIZBOX_SIMBOX:-simbox}" -q native devices --json 2>/dev/null |
      python3 -c 'import json,sys; sys.exit(not any(d["name"] == sys.argv[1] and d["state"] != "off" for d in json.load(sys.stdin)))' "${IFIZBOX_SIM_DEVICE:-ifizbox}" && echo y || true)
    [ -n "$on" ] || sh "$ui" USER boot >&2
    sh "$ui" USER install "$pkg" >&2
    sh "$ui" USER launch >/dev/null 2>&1 || echo "installed, but launching failed (docs/simulator.md)" >&2
    got=$(sim_installed || true) ;;
  15)
    sh "$ui" USER install "$pkg" >&2
    got="$want_v $want_b" ;;
  7)
    scp -O -q -o ConnectTimeout=10 "$pkg" "$host:/tmp/iFizBox.deb"
    ssh -o ConnectTimeout=10 "$host" 'sudo -n apt-get install -y --allow-downgrades /tmp/iFizBox.deb' >&2
    got=$(ssh -o ConnectTimeout=10 "$host" 'dpkg-query -W -f "\${Version}" com.ryha.ifizbox') || got=
    got=${got%%-*}" ${got#*-}" ;;
esac
[ -n "${got% }" ] || { echo "installed, but couldn't read the version back" >&2; exit 1; }
[ "$got" = "$want_v $want_b" ] || { echo "installed $got, but $want_v $want_b was sent" >&2; exit 1; }
echo "installed iFizBox ${got% *} (${got#* }) on $device ($what)"
