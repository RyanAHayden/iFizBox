# Merge health (R141, 2026-12-14)

Question: why 5 repairs and 3 evictions from the merge queue in a day (seen from sunbird R46/F49)?

## What iFizBox's `.runner/run.log` shows

The sunbird counts (5/3) are not reproduced here; this repo's log has 3 gate failures on 2026-12-14, each "out of the queue for a repair":

| task | log line | cause |
|---|---|---|
| T182 (line 20624) | `T182: its gate failed; out of the queue for a repair` 00:29:41, then `repaired; back in the queue` 00:30:31, T183 filed (critical) 00:46:21 "a flaky, runaway or failing test" | a hung-phone test raced wall-clock bounds under load (T183 journal): a flake, not a clash |
| B662b (20715-20718) | `B662b: repair the merge into main: B662b's tests named a com.ryha ID (com.ryha.sideload) that test_brand forbids` | repo-wide guard test `test_brand` |
| B637 (20770-20773) | `B637: repair the merge into main: nav/ui.js's static import of icon-fade.js pushed startup to 125 modules` | repo-wide guard test: startup module cap |

Earlier days show the same shape: `grep "repair session committed"` in run.log lists ~35 repairs since 2026-11-20, nearly all guard tests that look across the whole tree (test_brand, test_assetnames, module cap 124/125, look-only CSS, storage-key spelling, launch-theme sets, .car contents).
On 2026-12-12 the module cap alone caused B629, B631, F583 repairs (lines 19213, 19257, 19262, 19934).

## Common cause

A task's own session never runs `tools/check.sh`. Its pre-`done` hook is `true`, and the gate runs only on the merge. So a rule that spans the tree (brand IDs, startup module count, look-only CSS) fails only after the task has finished, and a repair session then runs on the merge. Each failing task is taken out of the queue (an "eviction"), repaired, and put back at the back, which delays the tasks behind it.
Two of three failures today (B662b, B637) were deterministic and a cheap fast test would have caught them in the task's own session.
T182 was a flaky test (T183), a separate cause.

A smaller contributor, 2026-12-13 (lines 20424-20521): `main did not push: origin/main has moved` for B651, B652, F590, B653-B657. That is a push race (several finished tasks queued at once, main moves between merge and push), not a gate failure; the log says the next merge takes it in. It costs a retry, not an eviction.

## Fixes queued

- T: a fast `tools/check-fast.sh` (guard tests only: test_brand, test_assetnames, module cap, look-only CSS, storage keys) that the task's `done` hook runs, so these fail in the task's own session.
- Flaky tests stay with T183's pattern (fix what they race).

## Not verified

- The sunbird numbers (5 repairs, 3 evictions); only this repo's log was read.
- Whether the guard tests are fast enough for a pre-`done` hook; their runtime was not measured.
