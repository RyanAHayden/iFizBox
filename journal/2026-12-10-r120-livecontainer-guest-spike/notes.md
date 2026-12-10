# R120: iFizBox Lite as a guest inside LiveContainer on a free Apple ID

## Question

Can iFizBox Lite run as a guest inside LiveContainer on a free Apple ID, and can the guest do its own work from
inside: pair, sign, install, and re-sign and update LiveContainer itself? Does a website link reach the guest?

Verdict: works, with one caveat. Re-signing LiveContainer from inside keeps the guest's files but drops the Keychain
groups, which logs the guest out of its certificate and pairing. The fix belongs in `native/sign/Profile.swift`.
LiveContainer still needs its first install from a computer. Go.

## What I did

Setup was on the iPhone 15 Pro (iOS 27.0.1) with LiveContainer 3.8.0's release IPA. The lock was held by R119 at
first; this session waited with `wait-for iphone15` and then took it. Nothing from LiveContainer is copied into the
repo (AGPL); the IPA stayed in the scratchpad.

1. Sign-in on the spare free Apple ID (team 4549VNVVAG, Personal Team) through `web/app/core/gsa.js` from node (R116's
   route), 2FA code read from the phone's alert through WDA. The team had one certificate ("iloader"); a new one was
   made (machine name "R120 Test"), nothing revoked.
2. App ID `com.kdt.livecontainer.<TEAM>` made and a profile downloaded (entitlements: application-identifier,
   keychain-access-groups `TEAM.*`, get-task-allow, team-identifier; nothing else).
3. LiveContainer.ipa signed with zsign: bundle ID changed to the App ID, the 3 extensions (`PlugIns/`) removed,
   entitlements = application-identifier, team-identifier, get-task-allow, keychain groups
   `TEAM.com.kdt.livecontainer.shared` and `.shared.1` to `.shared.127` (as F254h's brief). Installed over USB with
   go-ios `ios install`.
4. Certificate import: `livecontainer://certificate?cert=<url-encoded base64 p12>&password=` opened with `ui-15.sh open`;
   LiveContainer opened its Settings and showed "Remove Certificate" (certificate taken).
5. Guest: `iFizBox.ipa` (Lite, v1.4.8 release asset) put in LiveContainer's Documents with afcclient (LiveContainer has
   file sharing on), then Apps > + > Install IPA File, picked in Files.
6. Bridge and signing in the guest over Web Inspector (`pymobiledevice3 webinspector cdp`): `signing.inspect` answered,
   `signing.import` of a free p12 and a free profile worked under LiveContainer's keychain groups.
7. Pairing from inside the guest: This iPhone > Pair This iPhone, 6-digit code, Developer Mode, then the verify, the
   tiny app's install and the LiveContainer reinstall, all through LocalDevVPN. LocalDevVPN is the 15's existing test
   route only: it is off the App Store since 2026-12-10, so it is not a route to ship. Whether any of this works
   without it (the pairing, install and verify over another route) was not tried.
8. Signing and installing from inside: a tiny test app (clang, `com.r120probe.tiny.<TEAM>`, its own free profile) was
   put in the guest's Documents (afcclient into LiveContainer's `Documents/Data/Application/<guest uuid>/Documents`) and
   `library.install` with route idevice signed it with the imported free certificate and installed it.
9. Self-update: `library.install {file, route: "idevice"}` on LiveContainer's own signed IPA (`lc.ipa`, in the library),
   from inside the guest, with the imported profile and certificate.
10. Website hand-off and share sheet: `ifizbox://sources` opened with the guest installed; the `livecontainer://`
    launch URL was tried; the share sheet was not opened (see What broke).

## Results

| Step | Result |
|---|---|
| Sign-in, App ID, profile (free, team 4549VNVVAG) | Done. One certificate existed; a second one was made. |
| LiveContainer signed by zsign, installed over USB | Installed. Launch refused until the Apple ID was trusted (Settings > General > VPN & Device Management); after Trust it launches. |
| Certificate by URL (`livecontainer://certificate`) | Taken: LiveContainer's Settings shows "Remove Certificate". |
| Lite 1.4.8 as a guest (Install IPA File) | Installed. Run launches it; Home shows "Signing Needs Setup". |
| Bridge in the guest (`signing.inspect`, `signing.import` p12 + profile) | Works. Mode sideload, profile kind Development, free true. |
| Pairing from inside | Works. LiveContainer asked once for Local Network (Allow). Developer Mode listed **"Pair with iFizBox"** (the guest's name). Code accepted; `idevice.status` paired "rp"; `idevice.verify` ok:true. |
| Sign and install from inside (tiny test app) | Works. The app is on the phone (`ios apps`). |
| Home screen: profile expiry | Banner "Profile Expires Soon" shown. |
| Self-update of LiveContainer from inside | The install finished, but the call never returned. installd killed LiveContainer (and the guest) mid-install. About 2 minutes later LiveContainer had a new bundle and container path (`ios apps`), and the guest and its Documents were still there: My Apps showed iFizBox 1.4.8. The self-update loop works, as R33 predicted. |
| Keychain after the self-update | Lost. The guest reported "The Keychain doesn't return the imported certificate with its key", and `idevice.status` answered paired null. See What broke. |
| Keychain groups, retested | Installing my own signing of LiveContainer with the 128 groups back (go-ios, as-is) made `signing.status` return the certificate again. |
| `ifizbox://sources` with the guest installed | Fails: LSApplicationWorkspaceErrorDomain 115, no handler. LiveContainer registers only `livecontainer://`. |
| `livecontainer://livecontainer-launch?bundle-name=com.ryha.ifizbox.app` | Launches the guest. `com.ryha.ifizbox` and `iFizBox.app` both answered "App ... not found". |
| Share extension | None for the guest. LiveContainer's own three extensions were dropped from the signed copy, and a guest's extensions are not installed. The share sheet was not opened, so this is by construction. |

Caveat on the first install: LiveContainer itself still has to get onto the phone first. iOS 27 refuses a free-profile
app from itms-services, so this route helps the weekly renewal and the 3-app limit, not the first install.

## What broke

1. **Keychain after re-signing.** `Profile.keychainGroups` in `native/sign/Profile.swift:126` returns only
   `[TEAM.<kept id>, TEAM.<bundle id>]`. It drops the app's own keychain-access-groups, so the re-signed LiveContainer
   lost its 128 groups (`TEAM.com.kdt.livecontainer.shared` and `.shared.1` to `.shared.127`), under which guests keep
   their Keychain items. The guest lost the imported certificate and its pairing. The free profile allows those groups
   through its `TEAM.*` group, so the fix is to keep them.
2. **Mid-install kill.** installd ends LiveContainer, and the guest with it, during its own re-install. The install
   finishes on its own. The call does not return, so a caller must wait and re-check rather than wait for the reply.
3. **`ifizbox://` does not reach a guest.** LiveContainer registers only `livecontainer://`. A website hand-off to the
   guest must use `livecontainer://livecontainer-launch?bundle-name=<bundle ID>.app`, where `bundle-name` is the guest's
   folder name under LiveContainer's Documents/Applications (`com.ryha.ifizbox.app`).
4. **No share sheet for a guest.** Lite's share-sheet entry does not exist in the guest.
5. **Free Apple ID sign-in is web-only** in this codebase. In the guest I imported the free certificate and profile by
   hand over Web Inspector; the in-guest Free Apple ID setup was not run.

## State left behind

- Tiny test app and LiveContainer uninstalled from the 15. LocalDevVPN left Disconnected. The "R120 Test" certificate
  revoked: the account is back to its one "iloader" certificate.
- App IDs `com.kdt.livecontainer.4549VNVVAG` and `com.r120probe.tiny.4549VNVVAG` stay on the Apple ID until they
  expire. The 15 stays registered as device "R120 iPhone" on that Apple ID, and the Apple ID's developer trust on the
  phone goes away with the last app.
- Scratch keys deleted; phone lock released.
- Settings > Developer Mode > Paired Devices still lists "iFizBox" (paired during the test). The 15 has no iFizBox
  installed.
- Slots (while the test ran, before the cleanup above): LiveContainer 1 and the guest-installed test app 1, so 2 of 3.
  The guest uses none.

## Method notes

Sign-in via `web/app/core/gsa.js` from node (as R116); 2FA code read from the phone's alert through WDA; zsign
signing on the desktop with the entitlements recipe above; guest files pushed with afcclient into LiveContainer's
Documents/Data/Application/<guest uuid>/Documents; bridge calls over Web Inspector (`pymobiledevice3 webinspector cdp`).

## Not verified

- `livecontainer://install?url=` (guest install by URL): I imported by the file picker instead.
- Installing LiveContainer from the website's own sign: I signed with zsign on the desktop, with the same entitlements
  recipe.
- The original unmodified LiveContainer IPA signed by the app's signer (healthkit and other entitlements the free
  profile lacks; extensions via removeExtensions).
- A renewal with a fresh profile: the reinstall reused the same profile, with the same expiry.
- Share sheet and Home Screen Quick Actions.
- Notifications.
- Behaviour on iOS before 27.
- The in-guest Free Apple ID setup.
