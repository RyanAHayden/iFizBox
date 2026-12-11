# The browser view of tools/ui-sim.sh (sourced): sim_serve, sim_boot_bg.
# x86sim refuses a boot while the load average is over 2x the CPUs; the runner's slots keep it there all day, so a
# boot (this script's, and the hub's own button) allows 8x unless the caller set X86SIM_MAX_LOAD.
export X86SIM_MAX_LOAD=${X86SIM_MAX_LOAD:-8x}

# sim_booted: succeeds when the device is running
sim_booted() {
  sb native devices --json 2>/dev/null | python3 -c 'import json,sys; sys.exit(not any(d["name"] == sys.argv[1] and d["state"] != "off" for d in json.load(sys.stdin)))' "$dev"
}

# sim_boot_bg: start a boot in the background and return at once (a boot takes 1 to 2 minutes). Under the lock as
# USER; does nothing when the device is running or someone holds the lock.
sim_boot_bg() {
  sim_booted && { echo "$dev is already running"; return 0; }
  sh "$here/tools/ui-sim.sh" lock USER >/dev/null 2>&1 || { echo "the simulator is in use: $(holder)" >&2; return 0; }
  nohup sh -c 'sh "$1" USER boot; IFIZBOX_UI_TIDY=0 sh "$1" unlock USER' sh "$here/tools/ui-sim.sh" >/dev/null 2>&1 &
  echo "booting $dev in the background"
}

sim_serve() {
  # Start boots the device too, so the view always shows a running iPhone.
  sim_boot_bg >/dev/null 2>&1 || true
  # ...and with iFizBox on it: once the boot has let go of the lock, install main when the app is missing or older
  # than main (tools/install-build.sh sim ensure), so the view always has iFizBox. In the background; log in
  # .runner/install/sim.log.
  ( i=0
    until [ "$(sh "$here/tools/ui-sim.sh" state 2>/dev/null | head -n1)" = free ] || [ $i -ge 60 ]; do i=$((i + 1)); sleep 10; done
    sh "$here/tools/install-build.sh" --bg sim ensure >/dev/null 2>&1 ) >/dev/null 2>&1 &
  # x86sim directly: simbox's serve can't pick the Tailscale port. On the tailnet the owner is known by their
  # Tailscale login (no token); a browser on this desktop needs none at 127.0.0.1. Stopping it (SIGTERM) takes the
  # tailscale serve entry down again. Without Tailscale: this desktop only.
  x86sim=$SIMBOX_HOME/engine/x86sim/current/x86sim.AppImage
  if tailscale status >/dev/null 2>&1; then
    exec "$x86sim" serve run --listen "127.0.0.1:$port" --tailscale --ts-port "$ts_port"
  fi
  exec "$x86sim" serve run --listen "127.0.0.1:$port"
}
