# Machine setup

Changes outside the repo that the project needs.

## agent-lab

The Lab (`docs/lab.md`, `[run.tools.lab]` in `runner.toml`) is started with `agent-lab open --adapter . --chat --tailnet`. The installed tool must have the `open` command.

- Not installed or too old: `uv tool install git+https://github.com/FIZL0/agent-lab`, or `uv tool upgrade agent-lab` for an existing copy.
- Without it, the Lab entry on the run's Tools page fails to start.
- Tailscale must be up, since the tailnet address comes from it.
