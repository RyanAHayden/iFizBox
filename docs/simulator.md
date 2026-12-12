# iOS Simulator on the Linux desktop

An iPhone 18 Pro on iOS 27.2 runs on this desktop with no Mac: [simbox](https://github.com/anshpay/simbox) (MIT)
drives [x86sim](https://github.com/x86sim/x86sim) (GPL-3.0), which runs Apple's own ARM64 simulator runtime on x86-64
Linux, its graphics on the GPU through Vulkan. Agents drive it with `tools/ui-sim.sh` under its lock, like the
phones; the runner's Tools page lists it as **iOS Simulator** with a live browser view.

## What it can check, and what it can't

It is a real iOS 27.2 with a real network (it reaches the internet and the LAN like any desktop program), so it can
check:

- the web view: Safari or the app's WKWebView showing `web/app/`, iOS WebKit's own rendering and bugs;
- layout on a Dynamic Island phone: safe areas, the status bar, rotation, Dynamic Type, dark mode;
- the launch screen, with a build of the app installed on it;
- live sources, deep links (`ifizbox://…`) and real examples, for screenshots and screen recordings (marketing,
  README).

It can't check anything that needs a real device: signing and provisioning profiles, installd and installing other
apps, VPN and pairing, the jailbreak (root helper, apt), push notifications from Apple, Home Screen icon caching. The
iPhone 15 Pro (`docs/iphone15.md`) stays the test phone for the Lite build and the iPhone 7 (`docs/iphone7.md`) for
the jailbreak build; web changes are still checked in Chromium first (AGENTS.md). The simulator replaces the Mac
Simulator route (ssh to the MBA) for layout and launch-screen checks.

## Using it

```sh
tools/ui-sim.sh state                    # 0 free, 75 busy (line 1 = holder), 69 missing
tools/ui-sim.sh lock T99
trap 'tools/ui-sim.sh unlock T99' EXIT   # in a script
tools/ui-sim.sh T99 boot                 # waits for the Home Screen: 1 to 2.5 min while other agents build
tools/ui-sim.sh T99 open https://ifizbox.com
tools/ui-sim.sh T99 shot home            # ref/sim/screens/home.png, 1206x2622
tools/ui-sim.sh T99 tap 603 1311         # screenshot pixels
tools/ui-sim.sh T99 swipe 603 2000 603 800 0.3
tools/ui-sim.sh T99 install path/to/App.app   # a simulator build, or a device .ipa (the Lite IPA installs)
tools/install-build.sh sim release       # or main: the latest release, or a build of origin/main
tools/ui-sim.sh T99 launch               # the brand's bundle ID
tools/ui-sim.sh T99 shutdown             # frees about 2.5 GB
tools/ui-sim.sh unlock T99               # stops a recording, goes Home; the device stays booted
```

`boot`, `shutdown`, `shot` and `record` need only simbox, the runtime and the device. The rest also need Apple's
simulator parts (Setup, below), and they must match the runtime. The parts on this desktop come from Xcode 27.2, so
`tap`, `swipe`, `launch`, `home`, `open` and `install` all work on the iOS 27.2 device (checked: a tap opens Settings,
a swipe scrolls it, `launch` opens the Lite build, the Allow and Sources taps work). iOS's "Open in …?" alert after
`open ifizbox://` needs a tap.

x86sim refuses to boot while the load average is over twice the CPU count. The runner keeps the load far above
that, so `tools/ui-sim.sh` (every command, `serve` and the hub's own Boot button included) sets `X86SIM_MAX_LOAD=8x`
unless you set it yourself; a boot then works beside a busy run (1 to 2 minutes). `tools/ui-sim.sh boot-bg` starts a
boot in the background under the lock as `USER` and returns at once; `serve` does that when the device is shut down,
so opening the view shows a running iPhone.

When `lock` fails because someone holds it, run `agent-runner run wait-for simulator` instead of polling. The runner
frees a dropped task's lock (`tools/ui-release.sh`).

**The browser view.** `tools/ui-sim.sh serve` runs x86sim's hub (what `simbox turbo serve` starts, run in the
foreground as the runner's start command needs) on `127.0.0.1:8103`, and through `tailscale serve` as HTTPS on the
tailnet only: `https://<this desktop's Tailscale name>:10000/` (`IFIZBOX_SIM_TS_PORT`; x86sim takes 443, 8443 or
10000, and 443 is taken here). The Tools page's **Use** opens that address, so it works on a phone on the tailnet; on
the tailnet you are the owner by your Tailscale login and need no token, and a browser on this desktop needs none
at `http://127.0.0.1:8103`. It is never on the public internet (no Funnel). Stopping it takes the tailscale serve
entry down. It shows the device's screen live (H.264 over HTTPS), takes clicks and typing (the same touch input as
`tap`, see above), and has its own screenshot and record buttons. The Tools page's Boot (`boot-bg`) and Shutdown take the lock
as `USER` while they run. Clicks in the view take no lock: don't use it while an agent holds the simulator.

**The Live app.** The Tools page's **Live app (main)** (`tools/ui-sim.sh live`) opens the same browser view and keeps
a build of main on the device: every 60 s (`IFIZBOX_LIVE_EVERY`) it compares `main`'s HEAD with the last one installed;
when it changed it builds the sideload IPA from a `git archive` of main in `.runner/live/` (needs `SWIFT_TOOLCHAIN` and
`IOS_SDK`, defaulting to the ones under `~/.local/share`; log in `.runner/live/build.log`), then boots the device if
needed, installs the IPA and launches it, under the lock as `USER`. When an agent holds the simulator it tries again
a minute later. The status bar, Home Screen and gestures are iOS's own.

**Installing a chosen build.** `tools/install-build.sh DEVICE release|main` (DEVICE `sim`, `15` or `7`) installs either
the latest GitHub release's asset (the Lite IPA for `sim` and `15`, the `.deb` for the iPhone 7 through ssh and apt) or
a build of origin/main made in a scratch worktree (`native/build.sh`, scratch files in `.runner/install/`). It goes
through that device's own script under its lock as `USER`, and prints the installed version; exit 75 means the device
is busy. `--bg` runs it in the background and sends the result to `agent-runner notify`; the log is
`.runner/install/DEVICE.log`. The Tools page's **Install latest release** and **Install main** buttons on the iOS
Simulator, iPhone 15 Pro and iPhone 7 cards use it. `tools/install-build.sh sim installed` prints the version on the
simulator. `sim ensure` installs main only when the app is missing or has an older build number than origin/main, and
`tools/ui-sim.sh serve` runs it in the background after the boot, so the view always has iFizBox.

## Device sweep

```sh
tools/sim-sweep.sh                                   # iPhone 18 Pro, 18 Pro Max, iPhone Duo, iPad Pro 13 (M5)
tools/sim-sweep.sh --presets iphone-18-pro,ipad-pro-13 --out /tmp/sweep
tools/sim-sweep.sh --fault overflow                  # self-check: every page must come out flagged
```

For each preset it creates a device `sweep-<preset>` (deleted afterwards; `--keep` keeps it), boots it, installs the
Lite IPA (`--ipa FILE`, else the one in `.runner/install/` (main's build before the release's), else the latest release's), opens Home, Sources, a
package (`IFIZBOX_SWEEP_PACKAGE`), Changes, Search and Settings by their `ifizbox://` links and saves a shot of each.
`index.html` in the output folder (default `ref/sim/sweep/<date-time>`) is the contact sheet: one row per device, a red
frame and the fault under each flagged page. The checks (`tools/sim/sweep_check.py`) read pixels: content cut off at
the right edge (sideways overflow), content in the notch or Dynamic Island zone, content in the home indicator zone.
A preset whose runtime isn't on this desktop, or that won't boot, is listed as skipped (`simbox native runtime fetch
<build>` gets a runtime; older iOS runtimes only when Apple's list has them). It takes the simulator lock, needs about
3 GB of free memory per device and some minutes per device, so run it only when asked or as a release step
(docs/release.md); it exits 1 when a page is flagged.

## Concepts on a real build

The concept skill (`.claude/skills/concept/SKILL.md`) shows a proposed change as a build on this simulator, with iOS's
own status bar and home bar: `tools/concept/sim-build.sh WORKTREE OUT.ipa` builds the Lite IPA of a scratch worktree
(about a minute), then `install`, `launch`, `open ifizbox://…`, `shot` and `record` as above; `tools/sim-sweep.sh
--ipa OUT.ipa` runs it on every device. Right after `boot` the device may still be starting: wait about 20 s before
`install`, or it fails with "Unable to lookup in current state: Shutdown".

## Recording a video

```sh
tools/ui-sim.sh T99 record start demo 60   # ref/sim/videos/demo.mp4, at most 60 s (300 at most)
tools/ui-sim.sh T99 open ifizbox://sources # ... taps, swipes, typing
tools/ui-sim.sh T99 record stop            # finishes the MP4 and prints its path
```

The MP4 is H.264 at the screen's size (1206x2622, 60 fps). x86sim takes NVIDIA's encoder whenever ffmpeg lists it,
which Arch's ffmpeg does with no NVIDIA card; `record start` then puts an ffmpeg shim first on the PATH that hides
it, so libx264 encodes (only for `record`: the hub's own record button may still pick NVENC). The network is real, so a recording can show
live sources and real apps; set the status bar first if it should read 9:41 with full bars (the hub's device page,
Simulate). Under heavy load a recording drops frames (about 38 s of video for 100 s of wall time), so it plays fast; record
when the desktop is quiet if timing matters. Videos stay in `ref/` (gitignored); trim or scale them with ffmpeg before they go anywhere.

## Setup (once per machine)

Nothing of it lives in the repo, and no Apple file is ever committed. simbox lives in `~/.local/share/simbox/`
(`src/` a clone, `venv/` its Python environment, `home/` its `SIMBOX_HOME`); x86sim keeps runtimes and devices in
`~/.local/share/x86sim/`. `~/.local/bin/simbox` is a two-line wrapper that sets that `SIMBOX_HOME` and runs the
venv's simbox, so `simbox` works by hand in your own shell on the same devices as the agents (`simbox native
devices`, `simbox native screenshot ifizbox --out shot.png`, `simbox native stop ifizbox`); `tools/ui-sim.sh` uses
it too.

```sh
git clone https://github.com/anshpay/simbox ~/.local/share/simbox/src
python3 -m venv ~/.local/share/simbox/venv
~/.local/share/simbox/venv/bin/pip install -e ~/.local/share/simbox/src
printf '#!/bin/sh\nexport SIMBOX_HOME="${SIMBOX_HOME:-$HOME/.local/share/simbox/home}"\nexec "$HOME/.local/share/simbox/venv/bin/simbox" "$@"\n' > ~/.local/bin/simbox
chmod +x ~/.local/bin/simbox
simbox engine install --backend x86sim --tag v0.12.9   # pinned; simbox's verified baseline
simbox native setup-xcode --pkg XcodeSystemResources.pkg      # or --xip Xcode.xip / --xcode-app (below)
simbox native runtime fetch 24B8117                     # iOS 27.2, about 8 GB from Apple, no Apple ID
simbox native create ifizbox --preset iphone-18-pro --gpu auto
simbox native status                                    # every line OK
```

`setup-xcode` takes Apple's SimulatorHID and CoreSimulatorBridge (touch input and the simulator bridge) out of
Xcode; there is no Xcode on Linux, so take `Xcode.app/Contents/Resources/Packages/XcodeSystemResources.pkg` off a
Mac (`scp mba:/Applications/Xcode.app/Contents/Resources/Packages/XcodeSystemResources.pkg …` then `--pkg`), or an
`Xcode.xip` downloaded with an Apple ID (the spare Apple ID can download it from developer.apple.com; its agreement
is accepted). The parts must come from an Xcode 27.x one, to match the iOS 27.2 runtime. Delete the copied file afterwards. The device is `ifizbox` (`IFIZBOX_SIM_DEVICE` picks another), the port
8103 (`IFIZBOX_SIM_PORT`).

The AMD GPU shares buffers through `/dev/udmabuf` (your user needs read-write access); `simbox native status` checks
it. A boot needs about 3 GB of free memory.

The Duo preset needs its own runtime (`simbox native runtime fetch 24B91016s`, about 8 GB); without it the sweep lists
the Duo as skipped.
