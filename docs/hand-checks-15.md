# Hand checks on the iPhone 15 Pro

## Renew LiveContainer link moves the expiry

Checked on the iPhone 15 Pro (iOS 27). Screens are in `ref/15/screens/t213-*.png`.

LiveContainer (the host, 3.8.0) is installed from Custom Install, with the IPA served over Tailscale, and is trusted
in Settings > General > VPN & Device Management. A Free Apple ID signed in again with the saved certificate, and the
host launches and still holds the iFizBox guest.

- The guest needs the free certificate handed to LiveContainer (`livecontainer://certificate`, p12 and password
  exported with the bridge's `signing.export`). Without it the guest shows "code signature is invalid".
- The guest keeps its own identity and Signed Apps list. Its saved certificate is replaced with the standalone app's
  (`signing.import` and its freeid entry), so nothing gets revoked. Signing in inside the guest asks for 2FA, the code
  shows on the phone; if gsa.apple.com answers HTTP 503, wait a minute and try again.
- A renew needs LocalDevVPN connected, the Free Apple ID signed in inside the running guest, and a valid pairing for
  the guest. A pairing made by the standalone app (same name, iFizBox) replaces the guest's and the renew stops with
  "Pair Again". Pair again from the guest: Settings > Privacy & Security > Developer Mode > Pair with iFizBox, code typed.
- Opening `livecontainer://livecontainer-launch?bundle-name=com.ryha.ifizbox.app&open-url=aWZpemJveDovL3JlbmV3LWhvc3Q=`
  (the base64 of `ifizbox://renew-host`) from the running guest re-signs and reinstalls LiveContainer. In the guest's
  Signed Apps its expiry moves from 2026-12-18T23:48:36Z to 2026-12-27T20:25:25Z (signed 2026-12-20T20:25:25Z).
- Not covered: a link launched from a Shortcuts automation with no Free Apple ID session in the guest. A cold launch
  has none; the guest stops with "Renew needs your Free Apple ID signed in" and opens the Free Apple ID group. The
  cold launch with a session is in "Time of Day renew link on a cold start" below, which also reads the device's real
  profile expiry with `pymobiledevice3 provision list`.

Left as: LocalDevVPN off, test servers stopped, the standalone app paired (the guest's pairing is lost until it is
paired again from the guest), LiveContainer installed and trusted, and both hold the standalone app's free certificate.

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

- Free Apple ID signed in (Certificate > Use a Free Apple ID > Sign In Again; no 2FA code was asked, the saved certificate was reused): Install fails with "Pair Again", and the alert offers OK, Fix and **Use the Signing Server**. Tapping it signs the app, then stops with "Free Apple ID Can't Install" (iOS doesn't install a free-ID app from the Signing Server; the in-app route on a free ID is This iPhone, through Clash). That refusal is the documented rule, not a fault.
- Paid development certificate (wildcard `com.ryha.*`, imported with the bridge's `signing.import`): the same "Pair Again" alert with **Use the Signing Server**; tapping it hands iOS the install link, and iOS asks "sign.ifizbox.com would like to install T214 Tiny". Install was tapped; the app showed on the Home Screen with the cloud (downloading) icon and stayed there for 5 minutes, and never appeared in the installed list. So the hand-off works; the install itself did not finish. Not known whether a Development profile can finish an install from the Signing Server at all (a stuck "R118 Test" icon from an older run sits beside it).
- Paid Apple Distribution certificate with an Ad Hoc profile (wildcard `com.ryha.*`, This iPhone listed; imported with the bridge's `signing.import`), a test app with an ID of its own (1.7 KB binary, served over Tailscale): Custom Install showed Profile "Ad Hoc". After Unpair This Device, Install failed with "Pair Again", and the alert offered **Use the Signing Server**. Tapping it handed iOS the link; iOS asked "sign.ifizbox.com would like to install T216 Tiny". Install was tapped with iFizBox left in front the whole time. The install finished within the first 20 seconds: the app showed in the installed list (signed by the Apple Distribution certificate) and on the Home Screen with its own icon, no cloud icon. So an Ad Hoc profile finishes a Signing Server install; the Development profile in the run above did not. Whether the Development profile, or something else in that run, stalled it is not narrowed further. Not run: keeping iFizBox out of the front with the Ad Hoc profile.

Put back after both runs: the app's original free Apple ID certificate restored via `signing.import` (serial 587B8DA0E58229C0CABEF2EA4B3CB8A4, from the export taken before the Ad Hoc run), pairing re-done (Paired, code typed in Settings > Privacy & Security > Developer Mode > Pair with iFizBox), test app removed, servers stopped. Screens are in `ref/15/screens/t216-*.png`.

Launching a test app on the 15 Pro: the empty test app (no scene delegate) starts and then crashes at once on iOS 27 (SIGTRAP, the system requires scene lifecycle adoption), which looks like a signing failure but is not. A test app with a scene delegate and a UIApplicationSceneManifest in its Info.plist (a plain green view, built with clang + ld64.lld against the iPhoneOS SDK) signed by `tools/ui-15.sh install` with the team's Ad Hoc profile launched with `ios launch`, stayed running, and showed its green screen (`ref/15/screens/t217-launch2.png`); the test app was then removed. This used the tool's own signing, not a Signing Server install, so the app that a Signing Server install produced was not launched.

Run on the iPhone 15 Pro: the launchable test app (scene delegate and UIApplicationSceneManifest in Info.plist, an ID of its own under the team's wildcard, 69 KB, served over Tailscale) was installed through a Signing Server install with the team's Ad Hoc profile. Tailscale must be open on the phone first, or Custom Install says "A server with the specified hostname could not be found". The signing folder (`~/sync/default/signing/`) holds the profile as `adhoc.mobileprovision` and its matching certificate as `cert.p12` (password in `p12-password.txt`): wildcard `com.ryha.*`, this phone listed, expires 2027-10-29. The certificate was imported with the bridge's `signing.import` after `signing.export` of the app's own certificate. Custom Install showed Profile "Ad Hoc". After Unpair This Device (Settings > Privacy & Security > Developer Mode > iFizBox), Install failed with "Pair Again"; Use the Signing Server handed iOS the link, and iOS asked "sign.ifizbox.com would like to install T219 Tiny". Install was tapped, and iFizBox stayed in front. Within 25 seconds the app was in the installed list, signed by "Apple Distribution: Ian Smith (S8NFX3A2LT)" with ProfileValidated true. `ui-15.sh launch` with the test app's ID started it; it stayed running (a Tiny process in `ios ps`) and showed its plain green screen. So an app that a Signing Server install produced launches and runs. Put back: the original certificate restored via `signing.import` (serial 587B8DA0E58229C0CABEF2EA4B3CB8A4), the app removed, and pairing redone (Fix in Installation & Signing > Pairing shows a code; Settings > Developer Mode > Pair with iFizBox > Pair, then type the code even though no field is showing; shows Paired). Servers stopped. Shots are in `ref/15/screens/t219-*.png`.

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

## Time of Day renew link on a cold start

Run on the iPhone 15 Pro (iOS 27) with LiveContainer 3.8.0 as the host and the guest iFizBox Lite at 1.7.0. The phone
was unlocked with no passcode, the screen on, LocalDevVPN connected, and LiveContainer force-quit and not running (07:24
local). A Time of Day automation (7:29 AM, every day, Notify off) ran Open URL with
`livecontainer://livecontainer-launch?bundle-name=com.ryha.ifizbox.app&open-url=aWZpemJveDovL3JlbmV3LWhvc3Q=` (the base64
of `ifizbox://renew-host`).

- The guest launched cold and started installing about 5 seconds later (07:29:08 local). No sign-in prompt appeared,
  in the screenshot or the log. LiveContainer was replaced and the phone went to the Home Screen.
- LiveContainer's real profile expiry, read from the phone with `pymobiledevice3 provision list`: before
  2027-01-04T12:21:30Z, after 2027-01-04T12:29:07Z. The guest's Signed Apps record agrees. At the start of the session,
  before any setup, it had not expired (2027-01-02T00:51:03Z), so it was not reinstalled.
- The move was only minutes because the Free Apple ID sign-in had refreshed the profile 8 minutes before. So this shows
  the cold path with a live session, not a renew days later, when the session is older.
- On a fresh start of the guest afterwards, the sign-in was still there (live session), the pairing was still there and
  verified, the certificate read back with no problem, and the pending-renew marker was cleared.
- Not a pass for the host: the renewed LiveContainer has no extensions. `pymobiledevice3 developer dvt ls` shows
  LiveContainer.app/PlugIns empty. The earlier install had LaunchAppExtension, LiveProcess and ShareExtension (their
  profiles are on the phone); neither of the day's two re-signs made a profile for them. Open: keep the extensions
  through a free-ID re-sign.
- Before the renew, the guest's own sign-in re-signed LiveContainer, and after that restart the guest showed "Signing
  Needs Setup" ("The Keychain doesn't return the imported certificate with its key. Remove the certificate and import
  it again."). It was cleared with signing.remove and signing.import from the guest's saved free-ID record, which
  forgot the sign-in, so the sign-in was done again. The cause is not found; it did not come back after the renewal's
  reinstall. Open: the guest must read its own imported certificate after a re-sign.

Left as: the Shortcuts automation and its shortcut deleted, LocalDevVPN disconnected, the standalone app paired again
(verified), and still on the paid certificate. The guest is 1.7.0 and signed in with the spare Free Apple ID, but its
pairing is now dead (the standalone's pairing replaced it), so a renew needs a pairing from the guest first. LiveContainer
has no extensions until it is installed again from the official 3.8.0 IPA.
