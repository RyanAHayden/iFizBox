# Hand checks on the iPhone 15 Pro

## Renew LiveContainer link moves the expiry

Not run yet. WebDriverAgent (`com.ryha.wda.xctrunner`) starts again: `ui-15.sh up` launches it. iOS had refused it
with amfid 0xe8008018, "The identity used to sign the executable is no longer valid", because the development
certificate WDA.ipa was signed with had been revoked. wda.log showed "could not get pid from response". Developer
Mode, app trust and the disk image were fine. The fix is a new Apple Development certificate and a wildcard
`com.ryha.*` development profile for this phone; WDA is re-signed with the rig's zsign and installed. The signing
files are in the rig's `wda-sign/` folder.

The renew check is still open. LiveContainer (the host) can't launch: its free-account profile has expired, so no
guest runs to open the renew link. Renewing needs the host reinstalled with a Free Apple ID signed in within the
running app (the 2FA code comes from the phone). Then open `ifizbox://renew-host` and compare the expiry in Signed
Apps before and after.

## LITE Sash switch (Theme > App Icon)

Run on the iPhone 15 Pro with the Lite IPA built from this branch (`native/build.sh ipa`, installed with `ui-15.sh install`).
Home Screen shots (in `ref/15/screens/`): `t207-home-on-sepia.png` (switch on) and `t207-home-off.png` (switch off).

- Switch on: the picker's icons wear the LITE sash, and the Home Screen icon wears it.
- Switch off: the footer reads "Your icons have no sash.", the picker's icons lose the sash, and the Home Screen icon is
  Sepia with no sash (after the icon is picked again; see below).
- The switch alone does not change the icon already on the Home Screen. The Home Screen icon updates when an icon is
  picked (iOS shows its "You have changed the icon" alert). Switching with the default icon set (not an alternate)
  changed nothing on the Home Screen, since the default icon cannot be swapped.

## Custom Install with the pairing broken, then Use the Signing Server

Run on the iPhone 15 Pro with the Lite IPA. Test app: a 49 KB app with an ID of its own (not iFizBox's), served over Tailscale. Custom Install shows the look, then pairing was broken with Unpair This Device (iOS Settings > Privacy & Security > Developer Mode > iFizBox). Shots are in `ref/15/screens/t214-*.png`.

- Free Apple ID signed in (Certificate > Use a Free Apple ID > Sign In Again; no 2FA code was asked, the saved certificate was reused): Install fails with "Pair Again", and the alert offers OK, Fix and **Use the Signing Server**. Tapping it signs the app, then stops with "Free Apple ID Can't Install" (iOS doesn't install a free-ID app from the Signing Server, and This iPhone needs Network Extensions). That refusal is the documented rule, not a fault.
- Paid development certificate (wildcard `com.ryha.*`, imported with the bridge's `signing.import`): the same "Pair Again" alert with **Use the Signing Server**; tapping it hands iOS the install link, and iOS asks "sign.ifizbox.com would like to install T214 Tiny". Install was tapped; the app showed on the Home Screen with the cloud (downloading) icon and stayed there for 5 minutes, and never appeared in the installed list. So the hand-off works; the install itself did not finish. Not known whether a Development profile can finish an install from the Signing Server at all (a stuck "R118 Test" icon from an older run sits beside it).

Put back: the app's original free Apple ID certificate (same serial), pairing re-done (Paired), test app removed, servers stopped.

## Time of Day automation with a passcode set

Run on the iPhone 15 Pro (iOS 27) with a six-digit passcode on. The target was the standalone Lite app (`ifizbox://`),
because LiveContainer cannot launch (its free-account profile has expired, "Unable to launch ... profile has not been
explicitly trusted"). Automation: "Open URL ifizbox://t206-passcode, every day at 2:30 PM", Run Immediately on, Notify off.
Lite was force-quit first (`ios kill`), the screen locked 10 minutes before.

- At 2:30 the screen woke to Enter Passcode, so the automation fired while locked. Lite was not in the running list.
  The Open URL action did not open the app over the passcode screen.
- After typing the passcode, Lite was in front, running (not before). The URL is handled once the phone is unlocked.
- So with a passcode, "run immediately" does not open an app while locked; it opens at the next unlock. Without a
  passcode (earlier check) it opened apps while locked.

Cleaned up: passcode turned off ("Turn Passcode On" is back), the shortcut deleted. WDA was started before the passcode
and never restarted. Not run: a guest started inside LiveContainer by the automation (the host cannot launch).
