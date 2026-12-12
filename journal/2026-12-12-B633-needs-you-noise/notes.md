# B633 Needs you fills with outcome noise

**Result: not possible from this slot.** B633 changes agent-runner's own Needs you list, not iFizBox. Per the person's note, no iFizBox code was changed.

## What I found
- agent-runner's source is not on this machine. `~/repos/agent-runner` does not exist, though AGENTS.md points to `/home/ryha/repos/agent-runner/run`. Only the installed copy exists (uv tool, 0.125.0, from github.com/FIZL0/agent-runner).
- I read a scratch clone of that repo (in the session scratchpad, not kept) to scope the work. I changed nothing in it and pushed nothing.
- Much of it is already in agent-runner (F735, F745, F747, B954):
  - `agent_runner/outcome_triage.py` queues checks the runner can run as T tasks and turns a partial's `--next` into a follow-up.
  - `outcome.route_runner_checks` and `tool_refusal` already handle skipped checks.
- The gaps match B633's four points:
  1. A device check on a configured `[run.tools]` entry is not queued as a task on the backlog. `settle_hand` only queues `machine_checkable` checks. A follow-up of a follow-up (F555 -> F558 -> F563) is not merged into the open one. `settle` only links a task that `plan add` refuses as the same work.
  2. `outcome.history_only` returns '' when `leftover` is set, so "Left behind" always becomes a Needs you card. It should go to `notes/outcome-history` and the journal.
  3. `outcome.summary` still words skipped checks as "not checked: <check>". It should say what to do and why.
  4. `plan.asks` lists each blocked task on its own. `shared_tools.asks` only groups tools that are missing. Tasks blocked on the same device problem (15 Pro off USB or Wi-Fi) need one item per tool that names the tasks it holds up.

## Where to queue it
In agent-runner's own plan, not iFizBox's. Suggested split, by file:
- `outcome_triage.py`, `outcome.py` for points 1 to 3.
- A new module for point 4, wired into `status.waiting_ok`.
- A new test file such as `tests/test_outcome_noise.py` that feeds each case and checks that the Needs you list holds only person-only asks, one per device problem.

## Not verified
Everything. No test was written or run and no fix was made. Reason: the agent-runner checkout is not reachable from this slot, and the person said to finish with a note in that case. Not reproduced.
