# B807c: double taps on slow-start buttons

The journal is here, not in the plan repo's `journal/`: the git fence refuses writes outside the worktree.

## What

- `oneAtATime(key, run)` and `tapBusy(key)` in web/app/nav/tapguard.js. A second tap on the same key while `run`
  is going gets null and starts nothing. Nothing is greyed.
- A run that fails or is cancelled frees the key at once. `linger(ms)` (passed to `run`) keeps the key taken longer,
  for a screen that is still coming up.
- browse.js oneTap now uses the wrapper; its busy set moved into tapguard.js, not duplicated.

## Reproduced on the unfixed code

Before the fix, the new tests in web/app/nav/tapguard-once.test.js and a new B807c test in
web/app/screens/queuerun.test.js were run against main's handlers. The only additions then were a test seam
(browse.js exports packagePages) and the wrapper, not yet used. Each FAILED on the old code, two quick taps starting
the thing twice ("2 !== 1"):

- app page Install; app page Custom Install
- Sign Options' Install; Sign Options' Save
- website Install (two Too Big alerts)
- Version History row
- Add Tweaks' Install
- package page gear
- My IPAs Install (nav bar); Save Signed IPA; Choose from Files
- installed app Modify sheet
- Wish List Install
- Upgrade All (sideload and jailbreak); Re-sign All
- progress page row Retry: the second tap stopped the retry (installs ['other'], expected ['other', 'lib', 'tweak'])

Re-sign All and Upgrade All ran twice, but the queue replaces jobs by id, so nothing visibly doubled. Guarded anyway,
since the task names them.

## Tried that failed

Three "later tap" steps of the new tests failed at first only because the sheet or alert was still open, or the app
was already queued; the tests now close it first, as a person would.

## After the fix

- All of the above pass (17 in tapguard-once.test.js; queuerun.test.js green).
- Whole web suite: 4812 pass, 0 fail. tools/check-fast.sh ok.

## Fixed after the spec review

Each new test failed before its fix.

- The sideload run page (apprun.js): a row's Retry is replaced by Stop, so the second tap stopped the retry.
- Retry All on both run pages is replaced by Hide. Both now drop taps for one sheet's length (`holdTaps`).
- Custom Install: an install that threw after the sheet closed never ended its promise, leaving the row taken.

Whole web suite after these: 4815 pass, 0 fail.

Not changed: a double tap on a failed row's main area shows the Log (harmless). Re-sign All and Upgrade All free their
key once queued; the Confirm sheet's own hold (B807a) covers the slide-in.

## Already safe (found by reading the code, not changed)

Package nav Install/Modify/Upgrade (oneTap); Confirm (run-once plus holdPage); jailbreak IPA install (its flags);
Remove, Delete, Sign Out, certificate removal (a sheet or alert opens first); Add Source from Sources, Manage and
search (alert, disabled button or HUD); progress page finish buttons (disabled); Apple ID sign-in and 2FA (flow.busy);
iPhone and Apple TV pairing (flags); certificate import (HUD or busy flag); review Send and Delete (busy); Apple TV
install, update and open; Sign Now (HUD at once).

## Start twice, not fixed here

Over the task's six code files, so installs, re-signs and removes came first. Found by reading; no test proves them.

- B813: Find More repo page's Add (Add Source), Build IPA with Tweaks, developer account Check Account
- B814: Write a Review (two sheets), Share All Logs, Share List / Save as File / Show QR Code, About (two alerts)

## Not verified

- No real device or Chromium run: the change is in the tap handlers, covered by node tests with a fake DOM; there is
  no visual change.
- The iOS 26 native alert path was not checked (it opens through the bridge; a short gap before it covers the button).
