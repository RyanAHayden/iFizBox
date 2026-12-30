# B818: the concept check leaked its Chromium and profile

In the repo's `journal/`: the git fence refused writes to the plan repo's `journal/` from this slot (it left an empty
`2026-12-29-b818-concept-check-leaks` folder there).

## Reproduced
Wrote `tools/concept/check_cleanup.test.mjs` and ran it against the unchanged `check.mjs` (same as main): it failed
on main before the fix, 0 of 5 passing, each with "processes left with the profile" (SIGTERM, SIGINT and SIGHUP
mid-run, a thrown error, a stand-in Chromium that ignores SIGTERM).

## Done
- `check.mjs`: the run is in try/finally (not re-indented, so merges stay clean); SIGTERM, SIGINT and SIGHUP clean up
  too (exit 143, 130, 129). The handlers are registered before the profile is made and Chromium started, both
  synchronous, so there is no gap. Cleanup runs once and sends SIGKILL after 3 s. A Chromium that can't be spawned
  is ignored as a spawn error, so the run ends as "didn't start" (exit 2) and removes the profile.
- `tools/concept/test_check_cleanup.py` runs the node test in `tools/check.sh` (the gate runs `test_*.py`, not this
  `.mjs`); it skips without node, Chromium or /proc.

## Tried that failed
Waiting only for Chromium's main process still left a profile folder in the SIGTERM case. Cause taken to be a child
process writing into it after the removal: Chromium's stderr is now a drained pipe and cleanup waits for "close"
(every child holding it has exited), giving up after 5 s. The case passes since.

## Checked
- The new test passes 5 of 5 on the final code, twice.
- `check.mjs` on a real built concept page (iphone-se, light:classic) ran to its last line and left no profile. 7
  checks fail there, the same 7 with main's `check.mjs` on the same page: filed as B819.
- Spec review skipped: under 200 changed lines, no long-form brief.

- With `CHROMIUM` pointing at nothing: "Chromium didn't start", exit 2, no profile left.

## Not verified
none. (By design, a SIGKILL of `check.mjs` itself can't be cleaned up after.)
