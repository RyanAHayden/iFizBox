# R120: iFizBox Lite as a guest inside LiveContainer on a free Apple ID

## Status: waiting for the iPhone 15 Pro

The 15 Pro's screen lock was held by R119 when this task started (2026-12-10), so no phone step has run yet.
This session gave up its slot with `wait-for iphone15` and goes on when the phone is free.

## Done so far
- Fetched LiveContainer 3.8.0's release IPA (`LiveContainer.ipa`, 4.7 MB; the other asset, `LiveContainer+SideStore.ipa`,
  is not the one the task names) into the scratchpad. Nothing from it is copied into the repo (AGPL).

## Plan once the phone is free
1. Sign in the spare free Apple ID (as R116 did), make App ID `com.kdt.livecontainer.<TEAM>` with the keychain groups
   from F254h's brief, make a profile, sign the IPA with zsign, install through the USB route (LocalDevVPN is the
   15's existing test route only; it is off the App Store since 2026-12-10).
2. Put the Lite IPA in LiveContainer as a guest; check launch, signing, pairing install, re-sign and reinstall of
   LiveContainer itself, share extension, URL scheme, website handoff.

## Not verified
- Everything above: not run yet.
