# F627a: Apple TV re-sign notification, check on the iPhone 15 Pro

Question: does the Apple TV re-sign notification (native/Sources/AppleTVReminder.swift) arrive on the phone, and does its tap open the page?

Result: works. No code change.

## Method

- Built main's app with native/build.sh.
- Installed build/iFizBox.ipa with tools/ui-15.sh.
- Drove appletv.remind over `pymobiledevice3 webinspector cdp`.

## Observations

- Test note due about a minute ahead, url `#/home/appletv/x`, app left at the Home Screen. The banner appeared about 5 s after the due time. The card in Notification Center showed the LITE icon, title and body (notification.png, beside this file).
- Opening the card from Notification Center opened iFizBox at `#/home/appletv/x`. The page shows "Apple TV / Not Paired", as expected for an id that is no TV (tapped-page.png, beside this file).
- appletv.remind `[]` with iFizBox in front, one note already due (+15 s) and one still waiting (+90 s). Afterwards Notification Center held no iFizBox card, and the earlier delivered test cards were gone too. The waiting note never arrived.
  - The app also calls appletv.remind itself on launch and return (autoResign -> remindTvApps), so the removal of the earlier cards may have come from that call rather than the manual one. Both are the same native command.

## Test rig problems (not the app)

- A clear sent while Notification Center covered the app never ran. The web view does not run JS then, so eval times out. The waiting note arrived anyway.
- A short WDA tap on the card did nothing or only slid it open. A full right swipe opened it.
- A swipe from the top edge needs WDA's `/wda/dragfromtoforduration`, not `ui-15.sh swipe`.

## Phone state left

- This build of main installed.
- Paid certificate (signing.status free false).
- Test notifications cleared.
- Lock released.

## Not verified

- A real paired TV's id. Only the made-up id `x` was used, as the task said.
- A tap when iFizBox had been closed completely. It was only left, not killed.
- The banner while iFizBox is in front. The shots were taken before it would appear.
- Sound. The phone was on silent.
