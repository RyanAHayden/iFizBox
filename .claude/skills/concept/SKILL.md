---
name: concept
description: Make a UI concept for this repo — a proposed screen or change shown to the user before it's built — as a real build of the app running on the iOS Simulator (iOS's own status bar and home bar), published as recordings and shots; the live phone-frame page (tools/concept/build.py) only for what the simulator can't show. Use whenever you're asked for a concept, mockup, prototype, "show me what X would look like", or a UI proposal for approval.
---

# UI concepts

A concept is the real app with the change made, not a picture of it. You change the actual screen code in a scratch
worktree, build it as a Lite IPA, install it in the simbox simulator (docs/simulator.md) and publish recordings and
shots of it. The simulator is a real iOS 27.2: its own status bar, Dynamic Island, home bar, safe areas and WebKit,
not a drawn frame with a fake bridge. Never hand-copy the app's CSS or HTML into a mockup.

## Making one on the simulator (the default)

1. A scratch worktree on a throwaway branch, never the main checkout and never your task branch
   (`$SCRATCH`: your session's scratchpad). Concept code is not task code: don't commit it to a `task/*` branch.

       git worktree add -b concept/<short-name> "$SCRATCH/concept-<short-name>" main
       ln -s "$(git rev-parse --path-format=absolute --git-common-dir)/../ref" "$SCRATCH/concept-<short-name>/ref"

2. Change the real screen code there (`web/app/screens/*.js`, `*.css`, `icons/rowicons.js`, `core/*`), as much as the
   concept needs to show: the new page, rows and buttons, with sample data where real data would need a server.
   Tests aren't needed. Native changes (Swift) are fine too: the build is the real one.
3. Build the Lite IPA from that worktree (3 to 4 minutes on this desktop, so run it in the background;
   `native/build.sh ipa` with the toolchain defaults):

       tools/concept/sim-build.sh "$SCRATCH/concept-<short-name>" "$SCRATCH/<short-name>.ipa"

4. Install and look, under the simulator lock (wait with `agent-runner wait-for simulator` when busy; always unlock):

       tools/ui-sim.sh lock T99
       tools/ui-sim.sh T99 boot                      # a boot that returns early: wait ~20 s before install
       tools/ui-sim.sh T99 install "$SCRATCH/<short-name>.ipa"
       tools/ui-sim.sh T99 launch
       tools/ui-sim.sh T99 open ifizbox://sources    # the screen the concept is about (any ifizbox:// link)
       tools/ui-sim.sh T99 shot more-sources         # ref/sim/screens/more-sources.png
       tools/ui-sim.sh T99 record start more-sources 60   # taps/swipes, then: record stop
       tools/ui-sim.sh unlock T99

   The first launch after an install can sit on "Loading" for about 15 s: open the link again and shoot a few
   seconds later. Tap coordinates are screenshot pixels (1206x2622). Check the change really is in the IPA when the
   screen looks unchanged (`unzip -p x.ipa 'Payload/*/web/screens/home.js' | grep ...`): a title or route you edited
   may not be the one the screen you opened uses.
   Look at the shots yourself (Read the PNG). Set the era and theme in the app's own Settings > Theme, by taps.
   Dark mode, rotation and Dynamic Type are simulator settings (docs/simulator.md). The network is real, so live
   sources work. Sample data in the build is the concept's own code, not a bridge.
5. Other devices (when asked, or the change is about layout): the same IPA on every device of the sweep:
   `tools/sim-sweep.sh --ipa "$SCRATCH/<short-name>.ipa"` (iPhone 18 Pro, Pro Max, Duo, iPad Pro 13: contact sheet
   with layout checks, docs/simulator.md). The sweep takes the simulator lock itself under the name "sweep": run it
   as `IFIZBOX_TASK=T99 tools/sim-sweep.sh --ipa ...` so it takes over your lock instead of refusing. It takes
   10 to 18 minutes for the four devices: start it as a background command with `timeout 1800` (a shorter limit
   kills it before it writes `index.html`) and wait for `index.html`.
6. Publish: shrink the shots (and cut a short MP4 with `ffmpeg`, trimmed and scaled to about 390 px wide) and publish
   them in an Artifact page (`icon: "phone"`, a short title like "More Sources Live", a one-line description) with
   a line under each of what changed; send the user the link. Before/after: shoot main's build too
   (`tools/install-build.sh sim main`). To revise, rebuild, re-shoot and publish to the same path.
7. Delete the scratch worktree and branch when the concept is approved or dropped.

The look rules below apply to the code of the change either way.

## The look rules (read AGENTS.md's look-and-feel section first)

A concept is held to the same rules as shipped code, because approved concepts get built as they are:

- iOS 6 is the base style. Build the change from what `web/app/ios6.css` already draws: bar buttons (`.bar-button`),
  the App Store price button (`.price-btn`, as FREE in Browse and ADD in More Sources), grouped tables, segmented controls,
  switches, sheets and alerts (`nav/alert.js`, `nav/sheet.js`; `alert/confirm/prompt` don't work in the Artifact,
  the app's own alerts are DOM and do). No new visual styles: no new gradients, glows, highlights or bottom lines.
  A control the app doesn't have yet is drawn the way `ios6.css` draws its neighbours (sampled from the 4S's UIKit
  art, `ref/4s/artwork/`), and its dark-theme rules come with it (every palette in `palettes.css`).
- Icons: row tiles from `web/app/icons/rowicons.js` (add a tile there if a row needs a new one, same style),
  Cydia's section icons in `web/app/icons/sections/`. No Apple artwork, no system icons, no emoji, no SF Symbols.
- Group footers, wording and layout follow AGENTS.md (hints) and the screens beside the one you change. The name
  comes from `brand.js`, never spelled out.
- Only the screens the concept is about change; everything else is main as it is.

The controls outside the phone are plain page UI; leave them as the tool draws them.

## The live phone-frame page (only for what the simulator can't show)

Use `tools/concept/build.py` when the concept needs something the simulator has no way to give: the Website mode (a browser, no
shell), the jailbreak mode's look (the fake bridge's jailbreak flags), an era's iOS version the runtime isn't (iOS 5 to 14
styles' own status bars), several themes side by side with before/after against main, or a page a person opens on a
phone with no video. It is a drawn frame with a fake bridge: say so to the user. Steps:

1. A scratch worktree on a throwaway branch, never the main checkout and never your task branch:

       git worktree add -b concept/<short-name> "$SCRATCH/concept-<short-name>" main

   (`$SCRATCH`: your session's scratchpad.) Concept code is not task code: don't commit it to a `task/*` branch.
2. Change the real screen code there (`web/app/screens/*.js`, `*.css`, `icons/rowicons.js`, `core/*`), only as much
   as the concept needs to show live: the new page, rows and buttons, with sample data where the real data would
   need a server. Tests aren't needed for a concept.
3. Build the page from that worktree, using the tool from your own checkout:

       python3 tools/concept/build.py --app "$SCRATCH/concept-<short-name>/web/app" \
         --title "More Sources" --note "Sources > More Sources replaces Recommended" \
         --start '#/sources' -o "$SCRATCH/more-sources.html"

   `--before main` (the default) adds the before/after toggle against main; `--mode jailbreak|sideload|site` and
   `--device iphone-se|iphone-14|iphone-16|iphone-17-pro-max|ipad-mini` pick what it opens on (light Classic theme
   by default; every palette is in the Theme menu). The Theme menu also lists the eras of Theme > Style (iOS 6, the
   default, with its Light and Dark lists; then each other era with its own themes, e.g. iOS 7 · Light · White),
   read from `core/settings.js` (the style setting's options and `STYLE_PALETTES`), so an era added to the app
   shows up with no change to the tool. The build fails loudly if a module can't be bundled or an import
   names something that isn't exported.
   The iOS 26 style in the frame is an approximation: it has no native bars, menus, alerts or switch, because Chromium has no shell;
   the fake bridge reports `app.info` ios "26.0" so the style is offered, and the look-alikes stand in.
4. Check it in headless Chromium (needs `chromium`; about a minute):

       python3 tools/concept/build.py ... --standalone -o "$SCRATCH/check.html"
       node tools/concept/check.mjs "$SCRATCH/check.html" --modes jailbreak,sideload,site --route '#/sources' --shots "$SCRATCH/shots"

   `--themes` takes the Theme menu's values: `light:classic,dark:gunmetal` (the default) for iOS 6, and
   `<era>:<tone>:<theme>` for another era (`ios7:light:white,ios7:dark:oled`); it checks the app's `data-style`,
   `data-theme` and `data-palette` match. A concept that touches an era's CSS (`ios7.css`) checks that era too.
   It runs under a CSP like the Artifact viewer's and fails on any error, CSP refusal or request, window error
   events included (ResizeObserver's loop warning is one). At each device and theme it also drags a list by mouse
   on `--drag-route` (default `#/home/credits`, a page long enough to scroll on every device; `none` skips it): the
   pressed row's state, a touch seen by the app, the list following and gliding on, the rubber band at the top, a
   swipe back from the left edge; then it changes the device and back. Look at the shots.
5. Publish the non-standalone file with the Artifact tool (`icon: "phone"`, a short title like "More Sources Live",
   a one-line description), and send the user the link. To revise, rebuild to the same path and publish it again:
   same file path, same URL.
6. Delete the scratch worktree and branch when the concept is approved or dropped.

## How it works (when something doesn't)

- `tools/concept/esm.py` bundles every module into one inline script (the Artifact's CSP allows no other host and
  no fetches): each module is an async function run inside `with (imports)` so imports stay live bindings;
  `import()` and `import.meta.url` (`concept://app/<path>`) go through the registry. Default imports/exports
  aren't supported (the app has none).
- `tools/concept/shell.js` runs first in the phone's iframe (a srcdoc): a fake `ifizboxNative` in the jailbroken
  and Lite modes (native/bridge.js's shape, `data-shell="app"` as App.swift sets it), the site's `/api/fetch`
  in Website mode, both answered from `tools/concept/sample.py`'s sample sources (repo fixtures; an unknown source
  answers a made-up empty one); an in-memory localStorage seeded with the theme as the app stores Theme's picks
  (`ifizbox.style` for the era, which theme-boot.js puts on `html[data-style]`, `ifizbox.appearance` for the tone,
  and `ifizbox.lightTheme`/`darkTheme` in an era that uses those lists); images as data: URIs; safe areas
  per device (`env(safe-area-inset-*)` becomes `var(--sa-*)` at build time); an iPhone or iPad user agent.
- The mouse is a finger inside the phone (`tools/concept/touch.js`, after shell.js), as in Chromium's device mode:
  the app gets pointer events with `pointerType: "touch"` and touch events, never the mouse, so its touch code
  runs (pressed rows, long press, swipe back, swipe to delete, pull to refresh, switches). A drag past 10 px pans
  the nearest scroller the element's `touch-action` allows, with momentum and a rubber band at the ends; the
  pointer gets `pointercancel` then, as a browser's would. A tap ends in the compatibility mouse events and a
  click. `:active` in the app's CSS becomes `.concept-active` (set while the finger is down and not panning),
  `:hover` matches nothing and `(hover)`/`(pointer)` media queries answer as a phone (build.py `touch_css`,
  touch.js's `matchMedia`); the cursor is a round touch dot. Text fields keep the mouse's native focus and caret.
  The mouse wheel still scrolls natively.
- Changing the device loads a fresh app at the new size, on the same page (frame.html `load()` swaps in a new
  iframe): resizing the running app set off `nav/slide.js`'s ResizeObserver into "ResizeObserver loop completed
  with undelivered notifications". An open sheet or scroll position doesn't survive a device change.
- Calls the fake bridge doesn't know answer null, as in `tools/readme_shots.py`'s capture route. If a concept needs
  data the sample hasn't got, add it to `sample.py` (fixtures only, nothing fetched) rather than faking it in screen
  code.
- The page must stay under 16 MB (the build checks); a concept usually adds kilobytes to the ~5.5 MB base.
