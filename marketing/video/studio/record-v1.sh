#!/usr/bin/env bash
set -euo pipefail

cd /home/ryha/repos/iFizBox
OUT_MP4="/home/ryha/repos/iFizBox/ref/sim/videos/v1-tweaks-raw.mp4"
OUT_LOG="/home/ryha/repos/iFizBox/ref/sim/videos/v1-tweaks-events.jsonl"
mkdir -p "$(dirname "$OUT_MP4")"
rm -f "$OUT_MP4" "$OUT_LOG"

tools/ui-sim.sh lock VID1
trap 'tools/ui-sim.sh unlock VID1' EXIT

# Open iFizBox cleanly
if ! simbox native snapshot ifizbox 2>/dev/null | grep -q '"com.ryha.ifizbox"'; then
  simbox native tap ifizbox "iFizBox" 2>/dev/null || tools/ui-sim.sh VID1 launch
  for _ in 1 2 3 4 5 6; do
    sleep 1.2
    if simbox native snapshot ifizbox 2>/dev/null | grep -q '"Sources"'; then break; fi
  done
fi

now_s() { python3 -c "import time; print(f'{time.monotonic():.3f}')"; }
mark() {
  local ev="$1" kind="${2:-tap}" t
  t=$(python3 -c "import time; print(f'{time.monotonic() - float(\"$T0\"):.3f}')")
  printf '{"t": %s, "event": "%s", "kind": "%s"}\n' "$t" "$ev" "$kind" >> "$OUT_LOG"
  echo "  [$t s] $ev ($kind)"
}

# Prep: return cleanly to Sources root (in iOS 6 Light)
tools/ui-sim.sh VID1 tap 362 2460
sleep 0.7
tools/ui-sim.sh VID1 tap 362 2460
sleep 0.7
tools/ui-sim.sh VID1 tap 362 2460
sleep 1.0

# --- Start 60fps real iOS 27.2 recording ---
T0=$(now_s)
tools/ui-sim.sh VID1 record start "$OUT_MP4" 60
mark "sources-unified" "none"
sleep 1.8

# 1. Tap Havoc under Tweak Sources (600, 1625) to show real APT repo in sideload mode
mark "tap-havoc" "tap"
tools/ui-sim.sh VID1 tap 600 1625
sleep 2.2

# 2. Back to Sources (100, 250)
mark "back-sources" "tap"
tools/ui-sim.sh VID1 tap 100 250
sleep 1.2

# 3. Tap FIZL0 under App Sources (600, 1210)
mark "tap-fizl0" "tap"
tools/ui-sim.sh VID1 tap 600 1210
sleep 1.8

# 4. Tap openMX (600, 765)
mark "tap-openmx" "tap"
tools/ui-sim.sh VID1 tap 600 765
sleep 1.8

# 5. Tap Add Tweaks (600, 890) -> reveals Works in Any App (real Havoc tweaks!) + Canister + From Files
mark "tap-add-tweaks" "tap"
tools/ui-sim.sh VID1 tap 600 890
sleep 2.4

# 6. Tap ADD on Speedster (1075, 1815) -> real Havoc tweak added!
mark "add-speedster" "switch"
tools/ui-sim.sh VID1 tap 1075 1815
sleep 2.4

# 7. Tap ADD on NSLogViewer (1075, 1465) -> second real tweak added!
mark "add-nslogviewer" "switch"
tools/ui-sim.sh VID1 tap 1075 1465
sleep 2.4

# 8. Tap Details back (100, 250) -> shows openMX with both tweaks queued under Add Tweaks!
mark "back-details" "tap"
tools/ui-sim.sh VID1 tap 100 250
sleep 2.4

# 9. Tap Add Tweaks again briefly or scroll down to show details cleanly, then stop
mark "end" "none"
tools/ui-sim.sh VID1 record stop
echo "Recorded V1 cleanly to $OUT_MP4"
