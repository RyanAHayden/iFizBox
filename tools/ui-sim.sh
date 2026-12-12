#!/bin/sh
# Drive the local iOS 27.2 Simulator (an iPhone 18 Pro on this desktop, through simbox over x86sim: Apple's own
# simulator runtime on Linux, no Mac). Setup and what it can and can't check: docs/simulator.md.
# One agent at a time: every action needs the UI lock (the same contract as tools/ui-15.sh).
#   tools/ui-sim.sh state             0 free, 75 busy (line 1 = holder), 69 missing (line 1 = why); no lock taken
#   tools/ui-sim.sh lock ME           take the lock (fails, naming the holder, if someone else has it)
#   tools/ui-sim.sh ME boot           boot the device and wait for its Home Screen (about 30 s warm)
#   tools/ui-sim.sh ME shutdown       stop it (frees about 2.5 GB of memory)
#   tools/ui-sim.sh ME tap X Y        tap at screenshot pixels (1206x2622 portrait)
#   tools/ui-sim.sh ME swipe X1 Y1 X2 Y2 [secs]
#   tools/ui-sim.sh ME type TEXT      type into the focused field
#   tools/ui-sim.sh ME open URL       open a URL, e.g. ifizbox://sources or https://example.com in Safari
#   tools/ui-sim.sh ME install APP    install a simulator .app or a device .ipa (the Lite IPA installs)
#   tools/ui-sim.sh ME launch BUNDLE  launch an app; the brand's ID if BUNDLE is omitted
#   tools/ui-sim.sh ME home           Home
#   tools/ui-sim.sh ME shot NAME      screenshot -> ref/sim/screens/NAME.png (or NAME itself when it is a path)
#   tools/ui-sim.sh ME record start NAME [SECS]   record the screen -> ref/sim/videos/NAME.mp4 (or the path NAME),
#                                     in the background, at most SECS seconds (default and limit 300)
#   tools/ui-sim.sh ME record stop    finish the MP4 and print its path
#   tools/ui-sim.sh serve             the browser view (x86sim's hub) in the foreground: 127.0.0.1:8103 here, and
#                                     HTTPS on the tailnet only (tailscale serve, port 10000) for a phone; the
#                                     runner's Tools page starts it (runner.toml [run.tools.simulator])
#   tools/ui-sim.sh live              the Live app: the browser view, and main's sideload build rebuilt, installed and
#                                     launched on the device whenever main's HEAD changes (runner.toml [run.tools.liveapp])
#   tools/ui-sim.sh boot-bg           start a boot in the background and return at once (the Tools page's Boot button)
#   tools/ui-sim.sh unlock ME         stop a recording, go Home and release it; always do this when done, even after
#                                     a failure (IFIZBOX_UI_TIDY=0: just release it). The device stays booted.
# ME is your task ID. A lock unused for 30 minutes is stale and can be taken over. Keep
# `trap 'tools/ui-sim.sh unlock ME' EXIT` beside it in a script; the runner frees a dropped task's locks
# (runner.toml on_exit: tools/ui-release.sh).
set -eu
# The areas live in tools/sim/: common (settings), lock, serve, device, record.
sim=$(dirname "$0")/sim
. "$sim/common.sh"
. "$sim/lock.sh"
. "$sim/serve.sh"
. "$sim/device.sh"
. "$sim/record.sh"
. "$sim/live.sh"
case ${1:-} in
  state) sim_state ;;
  lock) sim_lock "$2" ;;
  unlock) sim_unlock "$2" ;;
  serve) sim_serve ;;
  live) sim_live ;;
  boot-bg) sim_boot_bg; exit 0 ;;
  ''|-h|--help) sed -n '2,30p' "$0"; exit 0 ;;
esac

me=$1; cmd=$2; shift 2
[ "$(holder)" = "$me" ] || { echo "take the lock first: tools/ui-sim.sh lock $me (held by $(holder))" >&2; exit 1; }
touch "$lock/owner"
case $cmd in
  record) sim_record "$@" ;;
  *) sim_device "$cmd" "$@" ;;
esac
