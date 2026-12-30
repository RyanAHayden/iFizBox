# R168: spare-limit proposal (website preload)

## Did
- Checked Needs you first: nothing had waited over 7 days (oldest 3 hours), so researched one new idea.
- Looked at HTML supplied by sources (allowlist rebuild in screens/depiction.js; the native bridge refuses calls
  that aren't from the app's main frame): no problem found.
- Then load speed. Proposal and figures: `docs/spare/R168.md`. Searched DONE.md and the journals for
  "modulepreload", "module preload", "import waterfall", and read the open and parked task list: nothing.
- Measuring script: `measure.mjs` here. `node measure.mjs <repo>/web/app` (needs chromium and openssl; it writes a
  throwaway certificate and profiles next to itself, so run a copy from a scratch folder).

## Tried that failed
- First run (3 samples, not interleaved) had preload at 50 ms slower than at 150 ms (1510 vs 751 ms), so reran with
  5 interleaved samples.
- Writing this journal to the plan repo was refused by the worktree fence, so it is here.

## Not verified
- Speed in Safari or on a phone: proposal only, nothing built or deployed.
- Speed on the live site with preload: needs a deploy.
- Effect of limited bandwidth: not simulated.
- The `tools/deploy.sh` change: not built.
