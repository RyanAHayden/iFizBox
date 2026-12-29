# B798b: the built-in VPN says which start failure it was

`LocalVPN.start()` said "didn't connect in 10 s" for three ends of the second start: never began, still connecting
after 10 s, and connected with no route to 10.7.0.1.

Obvious code fix: the `switch` at the end of `start()` gave `.neverBegan` and `.timeout` one string, and the no-route
branch returned `.timeout`.

## Before (main's code)

`test_vpn.py`'s new `test_each_start_failure_says_which` FAILED: `'return .noRoute' not found` (the branch read
`return .timeout`).

## Fix

- New `VPNStart.Stall.noRoute`; each end's error text is `Stall.said(limit:)` in `VPNStart.swift`. The code stays
  `vpn_failed`.
- `watch()` answers `neverBegan`, not `timeout`, when the status never began connecting by the limit (e.g. stuck
  disconnecting).
- `native/test_localvpn.py` pinned `return .timeout` for no route: updated (its first run failed on that).
- The texts don't name 10.7.0.1, an internal address that means nothing to the person.

After: `test_vpn.py` (28), `test_localvpn.py` (3, with the Swift harness) and the installroute node tests (35) pass,
and `native/build.sh ipa` builds.

The brief's journal folder in the plan clone is refused by the worktree write fence, so this is in the repo's
`journal/`.

## Not verified

- The messages on a real iPhone: the three failures can't be provoked without a temporary fault build. The Linux
  Swift harness and the source tests cover the paths.
