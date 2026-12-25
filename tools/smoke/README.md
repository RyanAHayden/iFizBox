# Browser smoke test

`node tools/smoke/smoke.mjs` runs `web/app/` in headless Chromium and drives it like a finger: a push (Home >
Settings > a Settings page), Back, an edge swipe back (CDP touch events), and a sheet opened and closed with Done.
It also opens the screenshots gallery above a group of rows and checks every frame that the rows never overlap it
and move with its edge, and that a loading skeleton swapped for content leaves no fading copy (none at all mid-push).
With `--shots` the gallery step runs at a tenth of its speed and is shot every 150 ms (`6-gallery-NN.png`).
Every animation on the way is recorded (`transitionrun`, `animationstart`, `document.getAnimations()` polled each
frame, and `Element.animate`); it fails if one animates a layout property (height, width, top/left, margins,
padding, ...), if a push/pop/swipe didn't land or didn't slide, or if the page threw.

It is not in `tools/check.sh`: it needs Chromium (a run takes about 10 seconds).

    node tools/smoke/smoke.mjs                 # the jailbreak app (fake bridge: every call answers null)
    node tools/smoke/smoke.mjs --site          # the website (no edge swipe there)
    node tools/smoke/smoke.mjs other/app/dir   # another copy, e.g. a scratch worktree's web/app
    node tools/smoke/smoke.mjs --keep          # also list every animation it saw
    node tools/smoke/smoke.mjs --shots DIR     # screenshots of each step

`CHROMIUM=<path>` picks the browser (default `chromium` on PATH). Exit codes: 0 passed, 1 a check failed, 2
Chromium didn't start.

## open.mjs: one route, a few taps, a shot

    node tools/smoke/open.mjs '#/settings/signing/free-id' --mode sideload --out free-id.png
    node tools/smoke/open.mjs '#/settings/signing/free-id' --mode sideload --text Cancel --shot before.png --out after.png
    node tools/smoke/open.mjs '#/changes' --swipe '.page.is-top .cell:left' --out swiped.png

Opens the route at 390x844, 3x, with the fake bridge and does the steps in the order given: `--tap CSS` and `--text T`
(real mouse events), `--swipe CSS[:left|:right]` (a touch drag across the element), `--edge-back`, `--wait MS`,
`--shot FILE`, `--eval JS`, `--answer METHOD=JSON` (what the fake bridge answers for a native call, default null).
`--mode` is `jailbreak` (default), `sideload` or `site`. `GET /apple/status` answers `{"on":true}`. In sideload mode
`links.status` answers the Safari extension on with YouTube's domains (`{available: true, apps: {...}, seen}`) and
`links.openSettings` `{opened: "safari"}`; in jailbreak mode `links.status` is `{available: false, apps: {}}`. The last shot is `--out`.
Exit 1 if a step found nothing or the page threw.

`--serve FILE` serves FILE at `/fx/<its name>`; `{{days:N}}` in it becomes the ISO date N days ago. `/slow/<name>`
answers the same file after 8 s once `/slowon` was fetched, to hold a refresh open. `/hang/<name>` answers it until
`/hangon` was fetched, then never (a source that hangs). `--cpu N` slows the page's main thread N times (a phone's pace). `--eval-file FILE` is `--eval`
with the JS read from a file. In sideload and jailbreak mode the fake bridge answers `net.fetch` for URLs on the
page's own origin (others get 404), so a source served with `--serve` can be added and refreshed.

### Changes recipe

A page whose rows come from native data (Changes) is empty until it has rows. The recipe in `tools/smoke/`:

- `changes-source.json` + `changes-seed.js`: serve the source and run the seed. The seed adds the source through
  `backend.addSource` and records Countdown 1.6, PPSSPP 1.13.2 and StikDebug 1.0 as installed.
- `changes-slow-source.json` + `changes-seed-slow.js`: a second, slow source, served at `/slow/`. `GET /slowon`
  holds its refresh open for 8 s.
- `changes-kinds.js`: run it first to record each row-swipe strip kind (`data-kind`) in `window.__kinds`; read it with
  `--eval "window.__kinds"`.

    node tools/smoke/open.mjs '#/changes' --mode sideload --serve tools/smoke/changes-source.json --eval-file tools/smoke/changes-seed.js --wait 1500 --eval "location.hash='#/sources'" --wait 500 --eval "location.hash='#/changes'" --wait 2000 --swipe '.pkg-row[data-id="com.neo.countdown"]:left' --out swiped.png

The hash hop sources, then changes, after seeding makes Changes draw the seeded rows.

### Scroll icons recipe

Icons in a long list must load while scrolling. `scroll-source.json` is a 500-app source with icons at `/fxicon/`; the
seed adds it, and `scroll-real.js` scrolls the open list 120 px a frame and reports "rows with an icon / rows on screen":

    node tools/smoke/open.mjs '#/sources' --mode sideload --serve tools/smoke/scroll-source.json --eval-file tools/smoke/scroll-seed.js --wait 2500 --eval "location.hash='#/sources/*'" --wait 1500 --text "Apps (No Section)" --wait 2500 --eval-file tools/smoke/scroll-real.js --eval '__scroll2()'

Every frame should show most rows with an icon (all `0/..` is the bug).

Pitfalls: a tab page stays in the DOM after you leave it, so `.page.is-top` and `--text` can match the other tab's
stale controls. Use a specific selector such as `.pkg-row[data-id="..."]`, or an `--eval` click.
