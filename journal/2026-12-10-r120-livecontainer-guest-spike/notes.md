# R120: iFizBox Lite as a guest inside LiveContainer on a free Apple ID

## Status: in progress (phone steps running)

The 15 Pro's lock was held by R119 at first; this session waited with `wait-for iphone15` and then took it.

## Done so far
- Fetched LiveContainer 3.8.0's release IPA (`LiveContainer.ipa`, 4.7 MB; the other asset, `LiveContainer+SideStore.ipa`,
  is not the one the task names) into the scratchpad. Nothing from it is copied into the repo (AGPL).

## Results so far (iPhone 15 Pro, iOS 27.0.1, LiveContainer 3.8.0 release IPA)
- Sign-in: the spare free Apple ID (team 4549VNVVAG, Personal Team) through `web/app/core/gsa.js` from node (R116's route),
  2FA code read from the phone's alert through WDA. The team had one certificate ("iloader"); a new one was made
  (machine name "R120 Test"), nothing revoked.
- App ID `com.kdt.livecontainer.<TEAM>` made, profile downloaded (entitlements: application-identifier,
  keychain-access-groups `TEAM.*`, get-task-allow, team-identifier; nothing else).
- LiveContainer.ipa signed with zsign: bundle ID changed to the App ID, the 3 extensions (`PlugIns/`) removed, entitlements
  = application-identifier, team-identifier, get-task-allow, keychain groups `TEAM.com.kdt.livecontainer.shared` and
  `.shared.1`-`.127` (as F254h's brief). Installed with go-ios `ios install` (USB).
  Result: **installed; launch refused until the Apple ID was trusted in Settings > General > VPN & Device
  Management; after Trust it launches** (My Apps screen).
- Certificate import: `livecontainer://certificate?cert=<url-encoded base64 p12>&password=` opened with
  `ui-15.sh open`: LiveContainer opened its Settings and showed "Remove Certificate" (certificate taken).
- Guest: put `iFizBox.ipa` (Lite, v1.4.8 release asset) in LiveContainer's Documents with afcclient (LiveContainer has
  file sharing on), Apps > + > Install IPA File > picked it in Files. **iFizBox 1.4.8 (com.ryha.ifizbox) was installed as a
  guest and Run launches it**: the Home page shows, with "Signing Needs Setup".
- The native bridge works in the guest: a Web Inspector page for the guest is listed (process LiveContainer),
  `ifizboxNative.call("signing.inspect")` answers, and `signing.import` of a free p12 and a free profile worked
  (Keychain use fine under LiveContainer's keychain groups): status mode "sideload", profile kind Development, free true.
- Pairing from inside the guest: This iPhone > Pair This iPhone shows a 6-digit code. LiveContainer asked once for
  Local Network ("The guest app is requesting for this permission": it is LiveContainer's prompt, Allow). Settings >
  Privacy & Security > Developer Mode listed **"Pair with iFizBox"** (the guest's name, not LiveContainer's); the code was
  accepted and the entry moved to Paired Devices. Afterwards `idevice.status` answered paired "rp" (RemotePairing) and
  `idevice.verify` answered ok:true, with LocalDevVPN connected (10.7.1.1 / 10.7.0.1, the 15's existing test route; it
  is off the App Store since 2026-12-10, so this route is only the test phone's).
- Signing and installing from inside the guest: a tiny test app (clang, `com.r120probe.tiny.<TEAM>`, its free profile)
  was put in the guest's Documents (afcclient into LiveContainer's `Documents/Data/Application/<guest uuid>/Documents`),
  `library.install` with route idevice signed it with the imported free certificate and installed it: **the app is on the
  phone** (`ios apps`).
