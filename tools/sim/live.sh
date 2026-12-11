# The Live app of tools/ui-sim.sh (sourced): sim_live, sim_live_build. The simulator running a build of main's HEAD.
# Needs the build's toolchain (docs/native.md "Building on Linux"): SWIFT_TOOLCHAIN and IOS_SDK, which default here to
# the ones on this desktop under ~/.local/share.
live_interval=${IFIZBOX_LIVE_EVERY:-60}

# sim_live_main: the main checkout (the worktrees' common git dir's parent); IFIZBOX_LIVE_REPO overrides it
sim_live_main() {
  [ -n "${IFIZBOX_LIVE_REPO:-}" ] && { echo "$IFIZBOX_LIVE_REPO"; return; }
  dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)"
}

# sim_live_build MAIN SHA: build the sideload IPA of main's SHA in a scratch copy (git archive: the main checkout is
# never touched); prints the IPA's path in .runner/live/
sim_live_build() {
  main=$1; sha=$2; work=$main/.runner/live
  rm -rf "$work/src"; mkdir -p "$work/src"
  git -C "$main" archive "$sha" | tar -x -C "$work/src"
  SWIFT_TOOLCHAIN=${SWIFT_TOOLCHAIN:-$HOME/.local/share/swift/swift-6.4.2-RELEASE-ubuntu24.04} \
  IOS_SDK=${IOS_SDK:-$HOME/.local/share/ios-sdk/iPhoneOS27.1.sdk} \
    "$work/src/native/build.sh" ipa >"$work/build.log" 2>&1 || { tail -5 "$work/build.log" >&2; return 1; }
  cp "$work/src/native/build/"*.ipa "$work/live.ipa"
  echo "$work/live.ipa"
}

# sim_live_deploy IPA: boot if needed, install and launch, under the lock as USER. Returns 1 (try again later) when
# someone else holds the simulator.
sim_live_deploy() {
  sh "$here/tools/ui-sim.sh" lock USER >/dev/null 2>&1 || { echo "the simulator is in use: $(holder)" >&2; return 1; }
  ok=0
  { sim_booted || sh "$here/tools/ui-sim.sh" USER boot; } &&
    sh "$here/tools/ui-sim.sh" USER install "$1" &&
    { sh "$here/tools/ui-sim.sh" USER launch || echo "launch failed (touch and launch need Xcode 27 parts: docs/simulator.md); the app is installed" >&2; } &&
    ok=1
  IFIZBOX_UI_TIDY=0 sh "$here/tools/ui-sim.sh" unlock USER
  [ $ok = 1 ]
}

# sim_live: the runner's start command for the Live app. Runs the browser view (unless the Tools page's simulator
# already does), then rebuilds and reinstalls the app whenever main's HEAD changes, until stopped.
sim_live() {
  main=$(sim_live_main); mkdir -p "$main/.runner/live"; seen=$main/.runner/live/installed
  if ! curl -sf -o /dev/null "http://127.0.0.1:$port/"; then
    (sim_serve) & hub=$!
    trap 'kill $hub 2>/dev/null' EXIT INT TERM
  fi
  while :; do
    sha=$(git -C "$main" rev-parse main)
    if [ "$sha" != "$(cat "$seen" 2>/dev/null || true)" ]; then
      if ipa=$(sim_live_build "$main" "$sha") && sim_live_deploy "$ipa"; then
        echo "$sha" >"$seen"; echo "live app at $sha"
      else
        echo "live app at $sha not ready; trying again in ${live_interval}s" >&2
      fi
    fi
    sleep "$live_interval"
  done
}
