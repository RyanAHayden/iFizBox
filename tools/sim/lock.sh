# The UI lock and state of tools/ui-sim.sh (sourced): sim_state, sim_lock ME, sim_unlock ME.
sim_state() {
  if [ -d "$lock" ] && [ -z "$(find "$lock/owner" -mmin +$stale 2>/dev/null)" ]; then  # the same stale rule as lock
    echo "$(holder)"; echo "the iOS Simulator is locked by $(holder)"; exit 75
  fi
  [ -x "$simbox" ] || { echo "simbox isn't installed ($simbox): docs/simulator.md"; exit 69; }
  timeout 10 "$simbox" -q native devices --json 2>/dev/null | grep -q "\"name\": \"$dev\"" ||
    { echo "no simulator device named $dev (or simbox didn't answer): docs/simulator.md"; exit 69; }
  echo free; exit 0
}
sim_lock() {
  if ! mkdir "$lock" 2>/dev/null; then
    if [ "$(holder)" != "$1" ] && [ -z "$(find "$lock/owner" -mmin +$stale 2>/dev/null)" ]; then
      echo "the iOS Simulator is locked by $(holder) (touched $(date -r "$lock/owner" +%H:%M)); try again later" >&2
      exit 1
    fi
    echo "taking over from $(holder)" >&2
  fi
  echo "$1" > "$lock/owner"
  # the runner slot that holds it, so tools/ui-release.sh frees it when that slot's session ends
  if [ -n "${AGENT_SLOT:-}" ]; then echo "$AGENT_SLOT" > "$lock/slot"; else rm -f "$lock/slot"; fi
  exit 0
}
sim_unlock() {
  [ "$(holder)" = "$1" ] || exit 0
  [ "${IFIZBOX_UI_TIDY:-1}" = 1 ] && { timeout 120 sh "$0" "$1" tidy || echo "couldn't tidy the iOS Simulator" >&2; }
  rm -rf "$lock"; exit 0
}
