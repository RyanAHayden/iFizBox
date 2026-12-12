# Device commands of tools/ui-sim.sh (sourced): sim_device CMD ARGS... (boot, shutdown, tap, swipe, type, open,
# install, launch, home, shot, tidy). Needs the lock already checked.
sim_device() {
  cmd=$1; shift
  case $cmd in
    boot)  # x86sim refuses a boot while the load is over 2x the CPUs or memory is short: wait up to 5 min for that
      sb native boot "$dev" --wait-slot 300 --timeout 300 >/dev/null && echo "booted $dev" ;;
    shutdown) sb native stop "$dev" >/dev/null && echo "stopped $dev" ;;
    tap) sb native tap "$dev" --x "$1" --y "$2" >/dev/null ;;
    swipe) sb native swipe "$dev" --coords "$1" "$2" "$3" "$4" --ms "$(python3 -c "print(round(${5:-0.3}*1000))")" >/dev/null ;;
    type) sb native type "$dev" "$1" >/dev/null ;;
    open)  # x86sim directly: simbox refuses a bare scheme such as ifizbox://
      "$SIMBOX_HOME/engine/x86sim/current/x86sim.AppImage" --phone "$dev" openurl "$1" >/dev/null ;;
    install)
      case $1 in /*) app=$1 ;; *) app=$PWD/$1 ;; esac
      sb native install "$dev" "$app" >/dev/null && echo "installed $1" ;;
    launch)
      [ $# -gt 0 ] || { . "$here/native/brand.env"; set -- "$BRAND_BUNDLE_ID"; }
      sb native launch "$dev" "$1" >/dev/null ;;
    home) sb native button "$dev" home >/dev/null ;;
    shot)
      p=$(out ref/sim/screens png "$1")
      sb native screenshot "$dev" --out "$p" >/dev/null && echo "$p" ;;
    tidy)  # unlock runs it: a recording finished, Home Screen. Only when the device is booted.
      sb native devices --json 2>/dev/null | python3 -c 'import json,sys; sys.exit(not any(d["name"] == sys.argv[1] and d["state"] != "off" for d in json.load(sys.stdin)))' "$dev" || exit 0
      [ -f "$recfile" ] && { sb turbo record stop "$dev" >/dev/null 2>&1 || true; rm -f "$recfile"; }
      sb native button "$dev" home >/dev/null 2>&1 || true ;;
    *) echo "unknown command: $cmd" >&2; exit 2 ;;
  esac
}
