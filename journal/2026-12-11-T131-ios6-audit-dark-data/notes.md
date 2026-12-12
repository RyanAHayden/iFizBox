# T131 R135 audit: Dark mode and data-dependent pages

Ran what R135 skipped, with tools/smoke/open.mjs (sideload mode, 390x844 at 3x).
Dark: set localStorage ifizbox.appearance=dark and reload (setting data-theme by hand is undone on the next push).
Data: tools/smoke/changes-source.json + changes-seed.js (Changes recipe), so Changes, Installed, Sources and the package page have rows.

Shots (shots/): home.png, changes-data-dark.png, pkg-dark.png, pkg-light.png, sheet1.png (Modify action sheet dark, share sheet dark, package lower half dark, Changes row swipe dark, Modify light), sheet2.png (Install rows dark, Free Apple ID dark, Installation & Signing dark, Sources dark, package light x2).

Result: no new finding. Dark Home, Changes, Installed, Sources, package page, Modify action sheet, share sheet, Free Apple ID and Installation & Signing all keep the iOS 6 look (grouped cells, dark nav bar, red/dark action sheet buttons, segmented Details/Reviews/Related).
The share sheet is an icon grid on a dark sheet, as in iOS 6's own share sheet.
Already filed and still seen: Free Apple ID Cancel/Sign In split button (F541), Known Safe pill on Sources (F544).

**Not verified**
- Real 4S side-by-side for these pages (did not take the iphone4s lock; the kit and ref/4s/screens are the comparison).
- Queue Confirm sheet and alerts needing native answers (fake bridge answers null); only the Modify action sheet and share sheet were reached.
