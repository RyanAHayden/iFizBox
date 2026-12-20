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
