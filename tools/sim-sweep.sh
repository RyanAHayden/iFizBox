#!/bin/sh
# Device sweep: boot each simulator device preset, install the app, open the main pages, save a shot per device and
# page and write one contact sheet (index.html) that flags layout faults. Run only when asked or as a release step
# (docs/release.md); never from tools/check.sh. Needs the simulator (docs/simulator.md) and takes its lock.
#   tools/sim-sweep.sh [--presets a,b,c] [--out DIR] [--ipa FILE] [--fault overflow|notch|homebar] [--keep]
#     --presets  default: iphone-18-pro,iphone-18-pro-max,iphone-duo,ipad-pro-13 (`simbox native presets` lists all)
#                a preset whose runtime isn't on this desktop or that won't boot is listed as skipped, not failed
#     --out      default ref/sim/sweep/<date-time>; the sheet is DIR/index.html
#     --ipa      the Lite IPA to install; default: origin/main's or the release's from .runner/install/, else the latest
#                release downloaded with gh
#     --fault    the self-check: paints that fault into every shot before the check, so it must show as flagged
#     --keep     keep the devices the sweep created (named sweep-<preset>); by default they are deleted
# Pages (deep links): home, sources, a package (IFIZBOX_SWEEP_PACKAGE, default com.ryha.ifizbox), changes, search,
# settings. Faults (tools/sim/sweep_check.py): sideways overflow, content under the notch or island, content under
# the home bar. Exit 1 when any page is flagged, 0 otherwise (also when a preset was skipped).
# Task ID for the lock: IFIZBOX_TASK or "sweep".
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
ui=${IFIZBOX_UI_SIM:-$here/tools/ui-sim.sh}
me=${IFIZBOX_TASK:-sweep}
presets=iphone-18-pro,iphone-18-pro-max,iphone-duo,ipad-pro-13
out= ipa= fault= keep=0
while [ $# -gt 0 ]; do
  case $1 in
    --presets) presets=$2; shift 2 ;;
    --out) out=$2; shift 2 ;;
    --ipa) ipa=$2; shift 2 ;;
    --fault) fault=$2; shift 2 ;;
    --keep) keep=1; shift ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) sed -n '2,19p' "$0" >&2; exit 2 ;;
  esac
done
[ -n "$out" ] || out=$here/ref/sim/sweep/$(date +%Y%m%d-%H%M%S)
case $out in /*) ;; *) out=$PWD/$out ;; esac
mkdir -p "$out"
simbox=${IFIZBOX_SIMBOX:-$(command -v simbox || echo "$HOME/.local/share/simbox/venv/bin/simbox")}
export SIMBOX_HOME=${SIMBOX_HOME:-$HOME/.local/share/simbox/home}
pkg=${IFIZBOX_SWEEP_PACKAGE:-com.ryha.ifizbox}
pages="home sources package changes search settings"
link() {
  case $1 in
    package) echo "ifizbox://package?id=$pkg" ;;
    *) echo "ifizbox://$1" ;;
  esac
}

# the IPA
if [ -z "$ipa" ]; then
  main=$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")
  for c in "$main/.runner/install/main-iFizBox.ipa" "$main/.runner/install/release-iFizBox.ipa"; do
    [ -f "$c" ] && { ipa=$c; break; }
  done
fi
if [ -z "$ipa" ]; then
  mkdir -p "$out/ipa"
  gh release download --repo RyanAHayden/iFizBox --pattern iFizBox.ipa --dir "$out/ipa" --clobber >&2 ||
    { echo "no IPA: pass --ipa FILE (the latest release couldn't be downloaded)" >&2; exit 1; }
  ipa=$out/ipa/iFizBox.ipa
fi
[ -f "$ipa" ] || { echo "no such IPA: $ipa" >&2; exit 1; }

"$ui" lock "$me" >/dev/null || { echo "the simulator is in use: $("$ui" state | head -n1)" >&2; exit 75; }
cur=
created=
cleanup() {
  if [ -n "$cur" ]; then IFIZBOX_SIM_DEVICE=$cur "$ui" "$me" shutdown >/dev/null 2>&1 || true; fi
  if [ -n "$created" ] && [ $keep = 0 ]; then "$simbox" -q native delete "$created" --stop >/dev/null 2>&1 || true; fi
  IFIZBOX_UI_TIDY=0 "$ui" unlock "$me" >/dev/null 2>&1 || true
}
trap cleanup EXIT

x86sim=$SIMBOX_HOME/engine/x86sim/current/x86sim.AppImage
# dismiss: clear what iOS puts over the page: "Open in ...?" after a link, the notifications prompt on the first launch.
# x86sim's snapshot lists an alert's buttons with their points; sweep_check.py turns one into a tap in shot pixels.
dismiss() {
  n=0
  while [ $n -lt 3 ]; do
    n=$((n + 1))
    "$x86sim" --phone "$dev" snapshot >"$out/.snap" 2>/dev/null || return 0
    "$ui" "$me" shot "$out/.snap.png" >/dev/null
    xy=$(python3 -I "$here/tools/sim/sweep_check.py" --alert-tap "$out/.snap" "$out/.snap.png")
    [ -n "$xy" ] || break
    "$ui" "$me" tap $xy >/dev/null 2>&1 || true
    sleep 2
  done
}

report=$out/report.tsv   # preset, page, file or "-", faults (; separated) or the skip reason
: >"$report"
flagged=0
for preset in $(echo "$presets" | tr , ' '); do
  dev=sweep-$preset
  export IFIZBOX_SIM_DEVICE=$dev
  echo "== $preset" >&2
  exists=$("$simbox" -q native devices --json 2>/dev/null | python3 -c 'import json,sys; print(int(any(d["name"] == sys.argv[1] for d in json.load(sys.stdin))))' "$dev" || echo 0)
  if [ "$exists" = 0 ]; then
    if ! "$simbox" -q native create "$dev" --preset "$preset" --gpu auto >"$out/$preset.log" 2>&1; then
      printf '%s\t-\t-\tskipped: create failed (%s)\n' "$preset" "$(tail -n1 "$out/$preset.log")" >>"$report"; continue
    fi
    created=$dev
  fi
  cur=$dev
  if ! { "$ui" "$me" boot && "$ui" "$me" install "$ipa" && "$ui" "$me" launch; } >>"$out/$preset.log" 2>&1; then
    printf '%s\t-\t-\tskipped: boot or install failed (%s)\n' "$preset" "$(tail -n1 "$out/$preset.log")" >>"$report"
  else
    sleep 5
    dismiss
    for page in $pages; do
      "$ui" "$me" open "$(link "$page")" >>"$out/$preset.log" 2>&1 || true
      sleep 4
      dismiss
      sleep 1
      f=$preset-$page.png
      "$ui" "$me" shot "$out/$f" >/dev/null
      if [ -n "$fault" ]; then faults=$(python3 -I "$here/tools/sim/sweep_check.py" "$out/$f" "$preset" --fault "$fault" | tr '\n' ';')
      else faults=$(python3 -I "$here/tools/sim/sweep_check.py" "$out/$f" "$preset" | tr '\n' ';'); fi
      [ -z "$faults" ] || flagged=$((flagged + 1))
      printf '%s\t%s\t%s\t%s\n' "$preset" "$page" "$f" "$faults" >>"$report"
    done
  fi
  "$ui" "$me" shutdown >/dev/null 2>&1 || true
  if [ -n "$created" ] && [ $keep = 0 ]; then "$simbox" -q native delete "$created" --stop >/dev/null 2>&1 || true; fi
  cur= created=
done
rm -f "$out/.snap" "$out/.snap.png"

python3 -I "$here/tools/sim/sweep_sheet.py" "$report" "$out/index.html"
echo "contact sheet: $out/index.html ($flagged page(s) flagged)"
[ "$flagged" = 0 ]
