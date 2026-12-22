#!/usr/bin/env bash
set -euo pipefail

cd /home/ryha/repos/iFizBox
OUT_MP4="/home/ryha/repos/iFizBox/ref/sim/videos/v2-eras-raw.mp4"
OUT_LOG="/home/ryha/repos/iFizBox/ref/sim/videos/v2-eras-events.jsonl"
mkdir -p "$(dirname "$OUT_MP4")"
rm -f "$OUT_MP4" "$OUT_LOG"

tools/ui-sim.sh lock VID2
trap 'tools/ui-sim.sh unlock VID2' EXIT

ensure_app() {
  if ! simbox native snapshot ifizbox 2>/dev/null | grep -q '"com.ryha.ifizbox"'; then
    simbox native tap ifizbox "iFizBox" 2>/dev/null || tools/ui-sim.sh VID2 launch
    for _ in 1 2 3 4 5 6; do
      sleep 1.5
      if simbox native snapshot ifizbox 2>/dev/null | grep -q '"Home"'; then break; fi
    done
  fi
}

now_s() { python3 -c "import time; print(f'{time.monotonic():.3f}')"; }
mark() {
  local ev="$1"
  local kind="${2:-tap}"
  local t
  t=$(python3 -c "import time; print(f'{time.monotonic() - float(\"$T0\"):.3f}')")
  printf '{"t": %s, "event": "%s", "kind": "%s"}\n' "$t" "$ev" "$kind" >> "$OUT_LOG"
  echo "  [$t s] $ev ($kind)"
}

tap_ax() {
  simbox native tap ifizbox "$1" >/dev/null || { sleep 1.2; simbox native tap ifizbox "$1" >/dev/null; }
}

# --- Prep (not recorded): start clean on Home in iOS 6 Light with Match Theme OFF ---
ensure_app
tap_ax "button:OK" 2>/dev/null || true
tap_ax "link:Home" 2>/dev/null || tools/ui-sim.sh VID2 tap 126 2430
sleep 0.5
tap_ax "link:Home" 2>/dev/null || tools/ui-sim.sh VID2 tap 126 2430
sleep 0.7
tap_ax "link:Theme"
sleep 0.8
tap_ax "button:iOS 6" 2>/dev/null || true
sleep 0.5
tap_ax "Light" 2>/dev/null || tools/ui-sim.sh VID2 tap 600 1370
sleep 0.5
tap_ax "link:Home"
sleep 0.5
tap_ax "link:Home"
sleep 0.5
tap_ax "button:OK" 2>/dev/null || true
sleep 0.6

# --- Start 60fps real iOS 27.2 screen recording ---
T0=$(now_s)
tools/ui-sim.sh VID2 record start "$OUT_MP4" 90
mark "start-home-ios6" "none"
sleep 1.2

# 1. Open Sources (shows real iFizBox, FIZL0, Provenance Emulator with Known Safe badges)
mark "tap-sources" "tap"
tap_ax "link:Sources"
sleep 1.2

# 2. Open FIZL0 source (shows openMX, OpenTennis, Party Board)
mark "tap-fizl0" "tap"
tools/ui-sim.sh VID2 tap 600 1085
sleep 1.4

# 3. Open openMX app page (y=765 on FIZL0 source screen)
mark "tap-openmx" "tap"
tools/ui-sim.sh VID2 tap 600 765
sleep 1.5

# 4. Return to Home and open Theme
mark "tap-home" "tap"
tap_ax "link:Home"
sleep 0.4
mark "tap-theme" "tap"
tap_ax "link:Theme"
sleep 1.0

# 5. Flip Mode -> Dark (iOS 6 Gunmetal Dark!)
mark "mode-dark-ios6" "switch"
tools/ui-sim.sh VID2 tap 980 1370
sleep 1.4

# 6. Switch Style -> iOS 7 (Dark OLED Black!)
mark "style-ios7-dark" "switch"
tap_ax "button:iOS 7"
sleep 1.3

# 7. Flip Mode -> Light (crisp iOS 7 White!)
mark "style-ios7-light" "switch"
tools/ui-sim.sh VID2 tap 600 1370
sleep 1.3

# 8. Switch Style -> iOS 13
mark "style-ios13" "switch"
tap_ax "button:iOS 13"
sleep 1.4

# 9. Switch Style -> iOS 26 (Liquid Glass on real iOS 27.2!)
mark "style-ios26" "switch"
tap_ax "button:iOS 26"
sleep 1.5

# 10. Show Home + Sources in iOS 26 Liquid Glass!
mark "ios26-home" "tap"
tap_ax "link:Home"
sleep 1.4
mark "ios26-sources" "tap"
tap_ax "link:Sources"
sleep 1.4

# 11. Snap back to Theme -> iOS 6 Light finale!
mark "back-home" "tap"
tap_ax "link:Home"
sleep 0.5
mark "back-theme" "tap"
tap_ax "link:Theme"
sleep 0.8
mark "style-ios6-finale" "switch"
tap_ax "button:iOS 6"
sleep 1.4
mark "end" "none"

tools/ui-sim.sh VID2 record stop
echo "Recorded V2 cleanly to $OUT_MP4"
