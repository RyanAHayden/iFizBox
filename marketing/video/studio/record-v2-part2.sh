#!/usr/bin/env bash
set -euo pipefail

cd /home/ryha/repos/iFizBox
# Save our clean Part 1 (Home -> Sources -> FIZL0 -> openMX)
if [ -f ref/sim/videos/v2-eras-raw.mp4 ] && [ ! -f ref/sim/videos/v2-part1-browse.mp4 ]; then
  cp ref/sim/videos/v2-eras-raw.mp4 ref/sim/videos/v2-part1-browse.mp4
fi

OUT_MP4="/home/ryha/repos/iFizBox/ref/sim/videos/v2-part2-themes.mp4"
OUT_LOG="/home/ryha/repos/iFizBox/ref/sim/videos/v2-part2-events.jsonl"
rm -f "$OUT_MP4" "$OUT_LOG"

tools/ui-sim.sh lock VID2
trap 'tools/ui-sim.sh unlock VID2' EXIT

# Open iFizBox cleanly
if ! simbox native snapshot ifizbox 2>/dev/null | grep -q '"com.ryha.ifizbox"'; then
  simbox native tap ifizbox "iFizBox" 2>/dev/null || tools/ui-sim.sh VID2 launch
  for _ in 1 2 3 4 5 6; do
    sleep 1.2
    if simbox native snapshot ifizbox 2>/dev/null | grep -q '"Home"'; then break; fi
  done
fi

now_s() { python3 -c "import time; print(f'{time.monotonic():.3f}')"; }
mark() {
  local ev="$1" kind="${2:-tap}" t
  t=$(python3 -c "import time; print(f'{time.monotonic() - float(\"$T0\"):.3f}')")
  printf '{"t": %s, "event": "%s", "kind": "%s"}\n' "$t" "$ev" "$kind" >> "$OUT_LOG"
  echo "  [$t s] $ev ($kind)"
}

# Prep: return to Home root (pixel tap on Home tab twice), ensure iOS 6 Light
tools/ui-sim.sh VID2 tap 124 2460
sleep 0.7
tools/ui-sim.sh VID2 tap 124 2460
sleep 0.7
# Open Theme, ensure iOS 6 + Light, return to Home
tools/ui-sim.sh VID2 tap 890 1755
sleep 1.0
simbox native tap ifizbox "button:iOS 6" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 500
sleep 0.4
tools/ui-sim.sh VID2 tap 600 1370
sleep 0.5
tools/ui-sim.sh VID2 tap 124 2460
sleep 0.6
tools/ui-sim.sh VID2 tap 124 2460
sleep 0.8

# --- Start 60fps real iOS 27.2 recording of Theme & Era Switching ---
T0=$(now_s)
tools/ui-sim.sh VID2 record start "$OUT_MP4" 60
mark "home-ios6-light" "none"
sleep 1.0

# Open Theme
mark "tap-theme" "tap"
tools/ui-sim.sh VID2 tap 890 1755
sleep 1.2

# Flip Mode -> Dark (iOS 6 Gunmetal Dark)
mark "ios6-gunmetal" "switch"
tools/ui-sim.sh VID2 tap 980 1370
sleep 1.5

# Switch Style -> iOS 7 (OLED Black!)
mark "ios7-oled" "switch"
simbox native tap ifizbox "button:iOS 7" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 630
sleep 1.5

# Flip Mode -> Light (iOS 7 White!)
mark "ios7-light" "switch"
simbox native tap ifizbox "Light" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 1370
sleep 1.4

# Switch Style -> iOS 13
mark "ios13-light" "switch"
simbox native tap ifizbox "button:iOS 13" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 760
sleep 1.5

# Switch Style -> iOS 26 (Liquid Glass!)
mark "ios26-light" "switch"
simbox native tap ifizbox "button:iOS 26" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 895
sleep 1.6

# Flip iOS 26 -> Dark!
mark "ios26-dark" "switch"
simbox native tap ifizbox "Dark" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 980 1440
sleep 1.5

# Tap Home tab in iOS 26 Dark (shows the floating iOS 26 glass tab bar + dark Home!)
mark "ios26-home" "tap"
tools/ui-sim.sh VID2 tap 160 2430
sleep 1.5

# Tap Sources tab in iOS 26 Dark
mark "ios26-sources" "tap"
tools/ui-sim.sh VID2 tap 370 2430
sleep 1.5

# Back to Home -> Theme -> Snap back to iOS 6 Light!
mark "back-home" "tap"
tools/ui-sim.sh VID2 tap 160 2430
sleep 0.8
mark "back-theme" "tap"
simbox native tap ifizbox "link:Theme" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 890 1755
sleep 1.0
mark "ios6-back" "switch"
simbox native tap ifizbox "button:iOS 6" >/dev/null 2>&1 || tools/ui-sim.sh VID2 tap 600 500
sleep 0.5
tools/ui-sim.sh VID2 tap 600 1370
sleep 1.4
mark "end" "none"

tools/ui-sim.sh VID2 record stop
echo "Recorded V2 Part 2 cleanly to $OUT_MP4"
