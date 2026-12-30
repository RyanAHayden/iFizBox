# Machine setup

Changes outside the repo that the project needs.

## agent-lab

The Lab (`docs/lab.md`, `[run.tools.lab]` in `runner.toml`) is started with `agent-lab open --adapter . --chat --tailnet`. The installed tool must have the `open` command.

- Not installed or too old: `uv tool install git+https://github.com/FIZL0/agent-lab`, or `uv tool upgrade agent-lab` for an existing copy.
- Without it, the Lab entry on the run's Tools page fails to start.
- Tailscale must be up, since the tailnet address comes from it.

## iOS Simulator system image

The Simulator's pre-translated system image is under `~/.cache/x86sim/jc-<runtime build>`. When it is out of date, `simbox native status` warns "AOT image out of date", and boots are partly translated live, which is slow.

- Rebuild it: `x86sim aot --jc ~/.cache/x86sim/jc-<runtime build> update`. Check first with `x86sim aot ... status`. On 2026-12-29, 383 of 1484 chunks were stale or missing, and the update took under 2 minutes.
- `x86sim` is the AppImage of simbox's installed engine: `engine/x86sim/current/x86sim.AppImage` under `SIMBOX_HOME` (`docs/simulator.md`, Setup).
- Without the rebuild: slow or stalled boots. The rebuild did not cure every stall; the next boot still needed two waits.
