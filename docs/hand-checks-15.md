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

Not finished. WebDriverAgent starts again. Custom Install of a small test app (look through a Tailscale-served link, pairing broken by Unpair This Device in Developer Mode) stops at "Sign In Needed": this copy has no free Apple ID signed in, and that check comes before any This iPhone failure, so no Use the Signing Server offer appears. What the look kept did hold: the log says "Using the IPA downloaded for the look-first sheet". Next: sign the spare free Apple ID in (Use a Free Apple ID > Set Up, 2FA code alert), or use a paid certificate, then repeat; re-pair with Pair with iFizBox in Developer Mode afterwards.
