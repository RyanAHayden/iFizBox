# B690 by hand: Free Apple ID page with only the saved ID

Checked 2026-12-21 in the iOS 27.2 Simulator (iPhone 18 Pro, `tools/ui-sim.sh`), Safari, on a build of this worktree's `web/app`.

Setup: `web/app` served at the root of `http://127.0.0.1:<port>/` (the page redirects when served under `/app/`). A seed page wrote
`localStorage["ifizbox.freeid"]` with a saved Free Apple ID (team, serial, base64 p12, expiry in 5 days, no profile)
and `ifizbox.firstVisit=later`. No sign-in was run, so there is no live Apple session. Then the page
`#/home/settings/signing/free-id` was opened.

Result (`b690-simulator-shot.png`): Next Step reads "1. Sign in again" with a chevron; the later steps (2 Install on a
computer, 3 Turn on Developer Mode, 4 Trust the developer) are listed below it. There is no "Free Apple ID" group with
ticks, so neither "Signed in" nor "Certificate and profile" is ticked. The Computer Install block shows "Sign In Again".

Not checked: tapping Sign in again (it needs a real Apple ID sign-in).
