# YouTube sign-in prompt: what is known

Current facts, checked 2026-12-28. The cause is not found. No test Google account is on this machine, so no real
sign-in prompt has been triggered.

## Problem

A re-signed YouMod (bundle ID com.google.ios.youtube) gets a Google sign-in prompt notification. Tapping it opens
YouTube, but the prompt with the two-digit number never appears.

## What differs from the App Store app

App Store YouTube 21.51.1 (installed on an iPhone 15 Pro, iOS 27, then removed) ships these app extensions:
NotificationServiceExtension, NotificationContentExtension, IntentsExtension, ShareExtension, WidgetKitExtension
and Extensions/AppMigrationExtension.

The YouMod IPA (YouMod_2.0.0_21.45.4.ipa) has no extensions. The mod's own build runs cyan with -uwef, and -e
removes all app extensions. So the missing extensions come from the mod's packaging, not from our signing. This is
not shown to cause the missing prompt. The push still arrives without them, and what the notification service
extension adds to a prompt push is not known.

The entitlements of the App Store copy and of the IPA's main executable match (the two versions differ, so the
programs themselves were not compared). Keychain groups:
EQHXZ8M8AV.com.google.ios.youtube, EQHXZ8M8AV.com.google.common.SSO and EQHXZ8M8AV.com.google.common.folsom.
App groups: group.com.google.YouTube, group.com.google.common and group.com.google.cy. Associated domains include
accounts.google.com and accounts.link.google.

## What the group fix and the mod do

Running groupFixPlan (web/app/core/groupfix.js) on the executable with a sample profile: the three app groups go to
the app's own folder, keychain groups are stripped, and passwords stay in the app's own group.

The mod does the same at run time. Its Sideloading.x sends SSOKeychainHelper, SSOFolsomKeychainUtils,
GULKeychainStorage, GNPEncryptionConfiguration (Google's notification library), CHMConfiguration and
FIRInstallationsStore to the default keychain group. It sends every app group to Documents/AppGroup and reports
bundle ID com.google.ios.youtube. These class names are in the shipped YouMod.dylib. The default group matches the
group the group fix pins to, so the code agrees. This has not been seen running.

## What is not a cause, as far as known

- Bundle ID: kept. The push arrives, and its topic is the Info.plist bundle ID.
- Signing team: pushes reach re-signed apps under any team.

Neither explains a missing screen after the tap. A server-side team check after the tap is not ruled out.

- The mod blocks promos, surveys and full-screen promo handlers. Its source hooks no notification or account-prompt
  classes that were found. Unlikely, not ruled out.

## Causes not tested

- Associated domains: any re-sign loses Google's associated domains, so https links to accounts.google.com and
  accounts.link.google do not open in the app. If the tap handler opens such a link, the prompt would be hidden.
  Not verified.
- SecKeyCreateRandomKey: the group fix rewrites keychain groups only for SecItemAdd, SecItemCopyMatching,
  SecItemUpdate and SecItemDelete (the hooks table in native/groupfix/groupfix.m). A permanent key made with
  SecKeyCreateRandomKey that names an original keychain group would fail with errSecMissingEntitlement. The mod
  redirects the Google groups itself, so this is unlikely for YouMod. A fix is in the plan.

## Workaround (general Google behaviour, not tested here)

On the sign-in screen, choose "Try another way". Or install Gmail or the Google app from the App Store and sign in
there. Those apps also receive Google prompts.

## Still needed

- A test Google account with Google prompts on, saved as a Login. None is on this machine: `agent-runner run login
  list` is empty and ACCESS.md has none.
- A decrypted, unmodified YouTube IPA, for the plain re-signed case.
- On the iPhone 15 Pro, a real prompt tapped in all three builds (App Store YouTube, plain re-signed YouTube,
  YouMod). Read Library/ifizbox-groupfix.log and the device log for each.

## Not checked

- The YouMod version the user has, and how it was signed.
- Whether the YouMod source at HEAD matches the shipped binary. Only class names were compared.
- The group fix launch log and device log for YouMod on a phone. They were not read: with no account there is no
  prompt to tap.
