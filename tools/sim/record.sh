# Screen recording of tools/ui-sim.sh (sourced): sim_record start NAME [SECS] | stop.
sim_record() {
  case ${1:-} in
    start)
      p=$(out ref/sim/videos mp4 "$2")
      # x86sim encodes with h264_nvenc whenever `ffmpeg -encoders` lists it, and Arch's ffmpeg lists it with no
      # NVIDIA driver: then the MP4 stays empty. Without libcuda, an ffmpeg shim hides NVENC so it takes libx264.
      if ! ldconfig -p 2>/dev/null | grep -q 'libcuda\.so\.1' && real=$(command -v ffmpeg); then
        shim=${XDG_RUNTIME_DIR:-/tmp}/ifizbox-sim-bin; mkdir -p "$shim"
        printf '#!/bin/sh\ncase " $* " in *" -encoders "*) "%s" "$@" | grep -v nvenc; exit 0 ;; esac\nexec "%s" "$@"\n' \
          "$real" "$real" > "$shim/ffmpeg"
        chmod +x "$shim/ffmpeg"; PATH=$shim:$PATH; export PATH
      fi
      sb turbo record start "$dev" --out "$p" --max "${3:-300}" >/dev/null && echo "$p" > "$recfile" &&
        echo "recording to $p (tools/ui-sim.sh $me record stop)" ;;
    stop)
      sb turbo record stop "$dev" >/dev/null
      cat "$recfile" 2>/dev/null; rm -f "$recfile" ;;
    *) echo "record start NAME [SECS] | record stop" >&2; exit 2 ;;
  esac
}
