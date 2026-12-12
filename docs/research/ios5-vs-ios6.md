# iOS 5 vs iOS 6: what the iOS 5 style still lacks

Sources: `ref/teehanlax/ios5/` (4300x3500 sheet) and `ref/teehanlax/ios6/` (3000x3000 sheet), `original-2x.png`
and `sheet.svg`. Side-by-side crops (left iOS 5, right iOS 6) are in `docs/research/ios5-vs-ios6/`.
Colours come from the SVG gradient stops where a layer title names the element, otherwise from a pixel of
`original-2x.png`.

**Baseline.** `web/app/ios5.css` (K19) is not on main yet, so "lacks" means: drawn by the iOS 6 base style and
different in the iOS 5 kit, minus what K19 already covers (status bar, nav bar and its buttons, Cydia 1.1.6 tab
and section icons with the tab spotlight, the pinstripe grouped background). The two kits are close: switch
colours (`#007fe9` on, `#1d2527` edge), slider gradients, cell height (88 px at 2x), cell corner radius, the red
badge and the blue checkmark are identical. The gaps are the ones below.

Layer coverage: the SVG layer names group into bars, buttons, tables, switch/slider, keyboard, alert, action
sheet, tab bar, search/URL fields, notification centre, lock screen, Siri-less phone art and the two kits' device
frames. The last three have no counterpart in the app and are listed in "Not drawn by the app".

## Gaps

### G1 Large buttons: hard-split gloss (action sheet, alert buttons, wide buttons)
iOS 5 draws a top half that fades light to dark and a flat, darker bottom half, with a visible mid line (`action-sheet.png`).
Stops (bottom to top): red `#ed1313 #e10111 #e7333f #ef838b`; light grey `#bfc1c3 #bfc1c3 #d1d3d5 #f5f5f5`;
dark grey `#454b53 #2b313b #353d45 #6d7177`; outline `#000000 #454951 #414141`.
iOS 6 uses a smooth gradient: light grey `#f1f1f1 #c1c3c5 #fdfdfd`, dark grey `#454d57 #2b2f37 #696b6f`.
Build: the action sheet and alert button skin. Files: `web/app/ios5.css` (new part), the action sheet and alert CSS.

### G2 Small blue/grey buttons outside the nav bar
iOS 5 blue button: `#2363dd #215fdd #396fdf #7397e9` (split). iOS 6: `#2361dd #215fdd #3b71e1 #79a1f3` smooth.
Row buttons (GET, UPGRADE) use this one. Edge `#81858b`.

### G3 Segmented controls
iOS 5 `Sort Buttons (multi)`: idle `#7e94b0 #7f93b0 #9dacbe`, selected `#4a6b99 #476999 #889fbd`, square 3 px
corners, plus a flat "active / label / label" bar variant. iOS 6 `Prev/Next Button`: `#6581a3 #abbbcd`,
black variant `#000000 #272727 #757575`, rounder 4 pt corners. (`segmented.png`)

### G4 Toolbars and search/URL bars
Toolbar gradient iOS 5 (pixels, top to bottom) `#b2bdcc #97a6bb #7c91ae #6f85a2`; iOS 6 `#c2cedd #97a9c2
#6f86a7 #597398` with keyline `#3f5b7f`. iOS 5 is lighter at the bottom and has no dark keyline. The URL and
search fields have a stronger inner top shadow in iOS 5 and a `#416bf1` text cursor. (`nav-search-bars.png`)
The app's search bar and the Cydia section filter use these.

### G5 Keyboard
iOS 5 keyboard: background `#848c98 #6a737f #4c5664` (darker, top to bottom), keys `#f9f9fa` to `#e5e7e8`, bottom
row `.?123 | space | Search/Go` with no microphone key and no `return`. iOS 6: background `#8d95a0 #79818d #5a6471`,
keys `#f5f5f6`, bottom row `123 | mic | space | return`. Only matters for the in-page fake keyboard, if any;
the real keyboard is the system's. Likely dropped. (`keyboard.png`)

### G6 Alert
Same dark blue body (`#131f40` vs `#132041`), iOS 5 header `#5b647a` vs `#616980`. The buttons are G1. The difference is
the button skin only.

### G7 Action sheet and share sheet
iOS 5 has no share sheet: sharing is a plain action sheet, title strip over `#60656f`, stack of G1 buttons
(Cancel is dark grey). iOS 6 has the dark-teal icon grid. iOS 5 sheet background `#878a92 #60656f` vs iOS 6
`#8e959c #60666f`. Build: render the share sheet as an action sheet list. (`action-sheet.png`, `pull-share.png`)

### G8 Plain lists and section bars
iOS 5 section bar (category bar) `#9aa7b0 #a9b3ba #b3bbc2`, white index letters on a thin bar; the iOS 6 sheet's
section bar was not sampled (compare in the crop). Plain list cells are white. (`plain-list.png`)

### G9 Switch and slider
Colours the same. iOS 5 knob has a lighter ring (no `#5b5b5b #8e8e8e #8e8e8e #777777` stroke gradient the iOS 6 knob has),
the track is a little thinner. Low value. (`switch-slider-badges.png`)

### G10 Badges, unread dot
Red and grey badges are the same. iOS 5 has the blue unread dot `#1f9dfb #8fc7fb` (Mail list). Cydia has no unread dot;
skip.

### G11 Tab bar
Black bar with gloss. iOS 5 gloss highlight `#838383` over `#2e2e2e` (hard split at half height), iOS 6 `#191919`
smooth. The selected spotlight is K19's. (`tabbar.png`)

### Same in both, no build needed
Grouped cells (white `#f7f7f7`, corner radius, 88 px row, grey `#ababab` edges), accessories (chevron, blue
checkmark), badges, HUDs (neither kit draws one), scroll indicators (neither kit draws one; iOS 5 only has the
A-Z index of G8), pull to refresh (neither kit draws one).

### Not drawn by the app
Notification centre, lock screen and the device frames in the iOS 5 sheet.

## Build tasks filed
One per part, each after K19, see `plan` (G1 buttons, G3 segmented, G4 toolbar and fields, G7 share sheet,
G8 section bar, G11 tab bar gloss). G2 is part of G1. G5, G6 (colour only), G9 and G10 are not filed (low value,
not drawn by the app).
