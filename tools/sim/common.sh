# Shared settings and helpers of tools/ui-sim.sh (sourced, never run).
lock=${XDG_RUNTIME_DIR:-/tmp}/ifizbox-sim-ui.lock  # outside the repo: shared by every worktree on this machine
stale=30
export SIMBOX_HOME=${SIMBOX_HOME:-$HOME/.local/share/simbox/home}
simbox=${IFIZBOX_SIMBOX:-$(command -v simbox || echo "$HOME/.local/share/simbox/venv/bin/simbox")}
dev=${IFIZBOX_SIM_DEVICE:-ifizbox}
port=${IFIZBOX_SIM_PORT:-8103}
ts_port=${IFIZBOX_SIM_TS_PORT:-10000}  # x86sim takes 443, 8443 or 10000; 443 is another service's here
here=$(cd "$(dirname "$0")/.." && pwd)
recfile=${XDG_RUNTIME_DIR:-/tmp}/ifizbox-sim-recording  # the MP4 being recorded, for record stop

holder() { cat "$lock/owner" 2>/dev/null || echo '?'; }
sb() { "$simbox" -q "$@"; }
# out DIR EXT NAME: NAME as a path when it has a slash or the extension, else DIR/NAME.EXT; always absolute
out() {
  case $3 in */*|*."$2") p=$3 ;; *) mkdir -p "$here/$1"; p=$here/$1/$3.$2 ;; esac
  case $p in /*) ;; *) p=$PWD/$p ;; esac
  mkdir -p "$(dirname "$p")"; echo "$p"
}
