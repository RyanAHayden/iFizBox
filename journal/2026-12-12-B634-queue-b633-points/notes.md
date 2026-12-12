# B634 Queue B633's four points in agent-runner's own plan

**Result: not possible from this slot.** No iFizBox code changed.

## What I did
- Read B633's notes (journal/2026-12-12-B633-needs-you-noise/notes.md).
- Cloned github.com/FIZL0/agent-runner into the scratchpad (it has its own plan/TODO.md; viewer permission ADMIN).
- Ran `agent-runner plan add` with AGENT_RUNNER_REPO pointing at the clone. It refused, writing nothing: "the current directory is in ar, but this slot works on iFizBox. Run the command from its own worktree".
- I did not hand-edit that TODO.md or push to that repo around the guard. The scratch clone was changed in no way.

## Tasks to file (run these from an agent-runner session, one per line)
1. B, files `agent_runner/outcome_triage.py,tests/test_outcome_noise.py`: a device check on a configured `[run.tools]` entry is not queued as a task on the backlog (`settle_hand` queues only `machine_checkable` checks), and a follow-up of a follow-up (F555 -> F558 -> F563) is not merged into the open one (`settle` links only what `plan add` refuses as the same work). Check: the new test feeds both cases and the Needs you list holds neither.
2. B, files `agent_runner/outcome.py,tests/test_outcome_noise.py` (after 1): `outcome.history_only` returns '' when `leftover` is set, so "Left behind" always becomes a Needs you card. It should go to `notes/outcome-history` and the journal. Check: a leftover-only outcome gives no Needs you item.
3. B, same files (after 2): `outcome.summary` words skipped checks as "not checked: <check>". It should say what to do and why. Check: test on the wording.
4. F, a new module wired into `status.waiting_ok`, plus its own test: `plan.asks` lists each blocked task alone and `shared_tools.asks` groups only missing tools. Tasks blocked on one device problem (15 Pro off USB or Wi-Fi) should give one Needs you item per tool, naming the tasks it holds up. Check: a test with several tasks blocked on one tool gives one item.

## Not verified
Nothing was reproduced or tested; no change was made. Why: plan add refuses cross-repo writes from this slot, and the agent-runner checkout is not on this machine (the clone was a scratch read).
