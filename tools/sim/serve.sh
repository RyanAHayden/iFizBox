# The browser view of tools/ui-sim.sh (sourced): sim_serve.
sim_serve() {
  # x86sim directly: simbox's serve can't pick the Tailscale port. On the tailnet the owner is known by their
  # Tailscale login (no token); a browser on this desktop needs none at 127.0.0.1. Stopping it (SIGTERM) takes the
  # tailscale serve entry down again. Without Tailscale: this desktop only.
  x86sim=$SIMBOX_HOME/engine/x86sim/current/x86sim.AppImage
  if tailscale status >/dev/null 2>&1; then
    exec "$x86sim" serve run --listen "127.0.0.1:$port" --tailscale --ts-port "$ts_port"
  fi
  exec "$x86sim" serve run --listen "127.0.0.1:$port"
}
