#!/usr/bin/env bash
# The lab chat on the real web/app (docs/lab.md): http://127.0.0.1:8104 here, and HTTPS on the tailnet only
# (tailscale serve, port 10004: a phone's browser needs a secure page for WebCrypto). Ctrl-C or SIGTERM stops both.
set -euo pipefail
cd "$(dirname "$0")/../.."
port=${LAB_PORT:-8104} ts_port=${LAB_TS_PORT:-10004}
command -v agent-lab >/dev/null || { echo "lab: install it: uv tool install git+https://github.com/FIZL0/agent-lab" >&2; exit 69; }
ts=
agent-lab --adapter tools/lab --chat --port "$port" "$@" &
lab=$!
trap 'kill $lab $ts 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM
if tailscale status >/dev/null 2>&1; then
  tailscale serve --https="$ts_port" "http://127.0.0.1:$port" &
  ts=$!
fi
wait "$lab"
