# R163: spare-limit proposal

- No Needs you item was older than 7 days (status, asks and sheets empty), so took one new idea.
- A read-only search agent audited `worker/`; picked the push source cap (`worker/src/push.js`, `runPushCheck`).
  Grepped DONE.md, TODO.md and docs: not planned, fixed or refused.
- Reproduced with an offline script against an in-memory database: 250 one-source devices, four runs, the same 200
  fetched each time.
- Read-only count query on the live push database (no tokens read): under the cap today. Numbers are in the ask
  file only, as the repo is public.
- Findings: `docs/spare/R163.md`. Written directly, not through the docs agent, to save the spare usage.
- The plan repo's journal folder is refused by the git fence, so this note is in the worktree.

## Not verified

- The server's Cloudflare plan (Free allows 50 outside requests a run): `wrangler.ifizbox.toml` and ACCESS.md do
  not say, and no dashboard or billing API was queried.
