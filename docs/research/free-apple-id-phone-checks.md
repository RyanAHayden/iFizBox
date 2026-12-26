# Free Apple ID and Safari links on the iPhone 15 Pro

Checked on iOS 27 with the Lite 1.6.0 build and a free Apple ID.

- **LiveContainer keeps a guest's Keychain items across a re-sign.** Signed with the free ID, it carries its own
  Keychain group plus `.shared` and `.shared.1` to `.shared.127`. A guest's signing certificate was the same before
  and after re-signing LiveContainer from iFizBox. A pairing record inside the guest was not checked.
- **Safari's Open banner shows the app's own icon, and Safari's Open prompt launches the re-signed app** with the
  video's link. Checked with a small stand-in under YouTube's bundle ID, not the real app.
- **BariStore (1.3.6 and 1.6.9) could not sign in** the account iFizBox had just signed in: Apple answered -20970.
  Its install through LocalDevVPN with an Apple ID is still untested.
