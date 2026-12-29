# R166: cron runs on Cloudflare Free limits

Measured 2026-12-29 on ifizbox.com (Worker `ifizbox`, Free plan). Covers the cron run's CPU, D1 queries, D1 rows and memory.

## Limits (Cloudflare docs, fetched 2026-12-29)

- CPU: 10 ms per cron run.
- D1: 1,000 queries per run (a `db.batch` counts as one).
- Outside subrequests: 50 per run.
- D1 rows: 100,000 written and 5 million read per day, account-wide.
- Memory: 128 MB.

## Live outcomes, 7 days (2026-12-22 18:00 to 2026-12-29 17:30)

GraphQL `workersInvocationsScheduled`, 336 runs:

- 129 `exceededResources` (38%), all ending at 2,056-2,058 ms CPU.
- 1 `scriptThrewException` (2026-12-28), made no D1 queries; cause unknown.
- The rest succeeded. Successful runs: min 47 ms, p50 106, p90 754, max 1,921 ms.
- No successful run is under 10 ms, so the 10 ms figure is not enforced strictly. About 2 s is where runs are killed. This is observed, not documented.
- The deployed Worker is the 2026-12-28 deploy, older than B796's push change.

## Where the CPU goes

D1 analytics joined by minute (D1 data only from about 2026-12-26 18:00: 143 runs, 59 `exceededResources`):

- In all 59, the push check had already written every device (19-20 writes).
- The Tweak Index (`worker/src/tweakindex.js`, runs after the push check in the same cron) had started and did few writes (1-6 in the recent ones).
- So the CPU is spent in the Tweak Index, not the push check.

## Cause: .deb unpacking in the Tweak Index

`inspectTweakDeb`, run locally in Node on the desktop against the live todo .debs:

| .deb size | CPU |
|---|---|
| 13.9 MB | 1,389 ms |
| 13.3 MB | 1,379 ms |
| 15.3 MB | 1,761 ms |
| 15.2 MB | 1,654 ms |
| 2.5 MB | 325 ms |
| under 0.2 MB | at most 14 ms |

All are under `DEB_MAX` (16 MB). A killed run records nothing for that .deb (tries is not raised), so the same .deb is picked again next run and blocks what is queued behind it. Example: havoc `com.ratnik00.nextclock` 1.2.2 (13.9 MB) still has tries=0. Unchecked .debs waiting behind it: packix 13, havoc 12, poomsmart 5.

## Push check (not a CPU problem today)

- Live: 19 devices, 72 followed apps, 14 sources (12 loaded, 1.6 MB, largest 536 KB), 21 parses = 5 ms CPU locally.
- Whole `runPushCheck` locally: 8 ms at 19 devices, 16 ms at 500, 19 ms at 995 (Node + SQLite, 4 apps per device).

## D1 queries and rows

- Queries per run: 5 + devices + pushes (schema batch 1, three ALTERs, one SELECT, one UPDATE per device, one record per push).
  - Live: 19 devices, 19 writes.
  - Simulated with a counter capped at 1,000: 19 devices = 24 queries; 500 = 505; 995 = 1,000 (ok); 1,200 throws "Too many API requests" with 205 devices not written.
- The Tweak Index shares the same 1,000 (live about 8-45 a run), so it is starved from about 950 devices.
- In `worker/src/index.js` a throwing push check also skips the Tweak Index (no catch).
- Devices written get a new turn, so the rest go first next run. If the limit falls between a sent push and its write, that device can get the same push twice.
- Rows written: each device costs 2 a run (the row plus the index `push_devices_checked`; live 38 for 19). That is 96 a day per device, so 100,000 a day runs out at about 1,040 devices.
- The index on `checked` alone does not serve `ORDER BY turn, checked`.
- Account total today: about 2,500 rows written a day. Rows read are far from the limit.

## Memory (not tested on Cloudflare)

The run holds every source's text at once. Up to 20 sources of up to 8 MB each is 160 MB, over 128 MB. Registration is open, so one registration naming 20 large sources could make every run die before writing anything. That device stays first in the order. Its CPU was 121 ms locally, so the limit it hits is memory, not CPU.

## Seen, not followed up

- The Tweak Index holds 30 sources with errors, many of them AltStore sources (not Tweak Sources). Not checked which app build sends them.
- The one `scriptThrewException` run (2026-12-28) made no D1 queries; cause unknown.

## Follow-ups filed

- B801 (normal): Tweak Index CPU budget and try counting (`worker/src/tweakindex.js`).
- B802 (low): push check D1 batching, drop the `checked` index, and no Tweak Index skip on a failing push check (`worker/src/push.js`, `worker/src/index.js`).
- B803 (low, after B802): push check memory cap (`worker/src/push.js`).

## Not verified

- No deploy or change on Cloudflare.
- CPU numbers for .debs and the push check come from Node on this desktop, not from Workers.
- Which .deb each killed run was on was not logged. This is inferred from D1 writes, the todo list and the local timings.
- The memory case was not reproduced on Cloudflare.
- Runs before 2026-12-26 18:00 are not attributed.
- 2 of the 14 live sources did not load from here.
