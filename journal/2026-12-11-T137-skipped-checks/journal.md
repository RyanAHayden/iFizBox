# T137 skipped Chromium/local checks, run

All with `tools/smoke/open.mjs --mode sideload` on the Changes recipe (changes-source.json + changes-seed.js, serving a source fixture), 390 px at 3x. Shots in `shots/`. No code changed; every check passed, so no B filed.

- **B593** hold of an upgrade row (StikDebug, Available Upgrades): menu reads `Upgrade / Ignore This Version / Share / Source`. No Mark as Not Installed. `shots/hold.png` (hold = a pointerdown, `shots/hold.js`, 900 ms wait).
- **B599** real app page (Changes > StikDebug), tap the blue Upgrade: the Confirm sheet opens with Upgrade StikDebug, Downloading 2.9 MB. `shots/confirm.png`.
- **F512** app page with the App Store lookup cache seeded (`shots/lookup-seed.js`, version 3.0 vs source 1.1): the source Version is red, an App Store row sits in the Version group, footer "This copy is older than the App Store's. Old copies of online apps may not sign in or connect." `shots/older.png`. (The seeded description "x" shows as a stray card; fixture only.)
- **F529** same page with `--answer signing.installed=` giving StikDebug a signing record, tap the Mark as Installed check button: action sheet "iFizBox will stop tracking when this app expires." with red Mark as Not Installed and Cancel. `shots/marksheet.png` (3x).
- **T102** the real app page (`shots/app.png`): the nav bar has the check and gear icons left of the word button Upgrade, which is the rightmost. Order is right on the real page.
- **T108** `node --test web/app/startup.test.js` five times with 32 busy-loop shells on the 16-core machine (load average 50): 5 pass, 0 fail. The loops were killed by pid.
- **T131** Confirm sheet and a `showAlert` alert (the app's own web alert) in dark mode (`data-theme=dark`, `data-palette=gunmetal`): `shots/confirm-dark.png`, `shots/alert-dark.png`. Both read well: dark rows and backdrop, buttons keep their iOS 6 art, alert text white on the blue panel.

Tried and dropped: first dark attempt set only `data-theme`, so the page stayed light; it needs `data-palette` too. First T108 load attempt printed nothing (my grep missed Node's `ℹ pass` lines); redone with the log read.

Where this lives: the plan clone's journal folder is fenced off from this slot, so the journal is in the repo's `journal/` folder.

**Not verified**: a real native alert (UIAlertController) in dark mode, since Chromium draws only the web alert; the phone itself. The iOS 6 theme only, no other eras.
