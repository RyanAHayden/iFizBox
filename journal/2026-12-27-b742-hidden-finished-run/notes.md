# B742: Lite, a finished install put away with Hide blocked the next one

An install run that ended with its page put away with Hide still counted as running until Show, then Return to
iFizBox. The next Install opened no Confirm.

**Cause:** `screens/queue.js` `runAppQueueRun` cleared `appRunning` only in the page's `onClose`.

**Why R31's check missed it** (the task says "still broken after R31"): R31 (2026-11-19) was a phone check of iOS
freezing or evicting iFizBox during an install. Hide didn't exist yet (F430, 2026-11-24). What let it through was F430
itself: its spec asked that a second run stays blocked while one is hidden, and its test asserted that a finished hidden
run still blocks. That assertion is now flipped.

## Failing on main, before the fix

- `node --test web/app/screens/apprun-hide.test.js`: 3 failed (the two new B742 tests and F430's "second run stays
  blocked" assertion for the finished state).
- Chromium, `tools/smoke/open.mjs '#/installed' --mode sideload` with fake lanes: the run ended hidden, Beta was queued,
  and the state was running true, Confirm not open, one strip (no Queue button).

## After

- `apprun-hide`, `apprun`, `apprun-aside` and `incoming-runpage` tests pass.
- Same smoke: running false, Confirm opens; confirming closes the old page and strip and a second run starts.
- Shots (`before.png`, `after.png`, `second.png`) and the smoke's script (`b742-setup.js`) are in the plan repo,
  `journal/2026-12-27-b742-hidden-finished-run/`.

## Fix

`apprun.js` calls `onAway(close)` when a pass ends with the page put away, and `onBusy()` when a pass starts.
`queue.js` unblocks on `onAway` and keeps the old page and strip (for Retry) until the next run passes its checks, then
closes it. The finished run lets go of the background hold at `onAway`, not at page close, so closing the old page
can't end the new run's hold.

## Decisions

- If the Signing walkthrough or a safety alert stops the next run, the old page stays.
- Retry on the old page blocks again.
- A run that ended in view still blocks until its page closes (unchanged).
- Failed apps stay queued, so they show up in the next Confirm, as after Close.
- The jailbreak app's run is not changed.
- Tests went into `apprun-hide.test.js`, not `apprun.test.js` as the task listed: the Hide tests live there.

## Notes

- This note is in the code repo: the worktree's write fence refused the plan repo's journal folder.

**Not verified**

- A real install on the iPhone 15 Pro: a web-only change, covered by node tests and Chromium with fake lanes.
