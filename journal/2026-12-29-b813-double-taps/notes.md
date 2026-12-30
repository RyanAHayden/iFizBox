# B813: double taps on Add, Build IPA with Tweaks and Check Account

Blocked on B807c. No product code changed.

- The task needs `oneAtATime` in `web/app/nav/tapguard.js`. B807c adds it, and `main` (4d34dc1c6) doesn't have it
  yet (B807c is unticked, its queued merge eae0776a2 is on no branch). A second wrapper would clash with that merge.
- The journal helper's write to the plan clone's `journal/` was refused by the worktree fence, so this note is here.

For the rerun:

- Find More repo page's nav bar Add: `web/app/screens/findmore.js`, `nav()` calls `addFromPage`. The list rows' ADD
  (`addButton`) is a different button.
- Build IPA with Tweaks: `web/app/screens/userapps.js`, `renderUserApp`'s row calls `buildWithTweaks`.
- Check Account: `web/app/screens/devaccount.js`, `accountGroup`'s row calls `checkAccount`.
- New test `web/app/screens/slow-starts-once.test.js`: two taps start once, a later tap works; see it fail first.

**Not verified**

- The double start was not reproduced (handlers read only): the work stopped before the test.
