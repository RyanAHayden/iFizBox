# R139: a LiveContainer guest's advert with TXT keys

Question: does a LiveContainer guest that registers `_remotepairing-pairable-host._tcp` through DNSServiceRegister, with
the TXT keys name, identifier, flags=1, minVer=17, model and authTag, make Developer Mode show a "Pair with <name>" row
for a name that is not iFizBox? iPhone 15 Pro, iOS 27.0.1, 2026-12-11.

## Result: not answered (the guest never ran)

No guest could run, so nothing was registered and no row could appear. R137 already showed the row from Open Minis
(same TXT keys), so the system side is known; what is open is only whether a LiveContainer guest's own registration
counts the same. Found on the way:

- A fresh free-ID certificate was not enough. I signed the spare Apple ID in again from the free-ID iFizBox on the
  phone (2FA code from the phone's own alert, no person), exported the new certificate with `signing.export` and
  imported it into LiveContainer: JIT-Less Mode Diagnose showed **Certificate Status: Valid**
  ([shot](shots/r139-lc-diagnose-valid.png)). The certificate imported before it showed **Revoked** (the same state R137
  saw), so R137's block was a dead certificate, as it said.
- With the valid certificate every guest still fails on Run with "The app is signed with the latest certificate but its
  code signature is invalid": the test guest ([shot](shots/r139-lc-guest-signature-invalid-valid-cert.png)), the same
  guest built with no signature from the linker or from zsign ([shot](shots/r139-lc-guest-unsigned-build-invalid.png)),
  and the iFizBox guest that was already installed ([shot](shots/r139-lc-guest-ifizbox-invalid.png)). So it is not my
  test app, not its linker (lld) signature, and not the TXT code.
- My reading, not proven: LiveContainer itself was signed earlier with an older certificate and its own profile lists
  that one. A guest signed with a newer certificate is refused by the system, even from the same team. R120 imported
  the certificate that LiveContainer was signed with, and it worked. LiveContainer has to be installed again with the
  new certificate and a new profile for it (R120's steps 1-4).
- Tried to do that from the free-ID iFizBox: `library.install` of the LiveContainer 3.8.0 IPA over the idevice route
  (LocalDevVPN on) answered `app_id_taken` twice, also with Keep Bundle IDs off. That raw call skips the page's own
  App ID step (`ownAppId` in `web/app/signing/route.js`); the page's Install IPAs route was not tried.
- A tweak dylib (`script/advert_tweak.m`, registers the same advert from a constructor) was put in LiveContainer's
  global Tweaks folder to ride in the iFizBox guest instead; the iFizBox guest does not start, so it never loaded.

## What I did
1. Added the TXT record (name=R139Guest, identifier, flags=1, minVer=17, model, authTag) to R137's test app
   (`script/advert_guest.m`, built with `script/build.sh`; `NOSIGN=1` and `LDEXTRA=-Wl,-no_adhoc_codesign` build the
   unsigned variant).
2. Free Apple ID sign-in in the iFizBox copy on the phone; Apple's Certificate Limit alert offered "iFizBox Website" and
   "iloader": I revoked "iFizBox Website" (the same choice as F445 and T87a).
3. Export, import into LiveContainer (it ignores an import while a certificate is set: Remove Certificate first),
   install of the guest through the Files picker, Run.
4. Builds with and without the linker signature; iFizBox guest with and without the tweak; the LiveContainer reinstall
   attempt above.

## Cleaned up
LiveContainer certificate removed, test guest uninstalled, test IPAs and the tweak removed from its Documents,
LiveContainer IPA removed from the iFizBox copy's Documents, LocalDevVPN disconnected (it was disconnected before),
Keep Bundle IDs back on in the free-ID iFizBox. The phone is locked back by `ui-15.sh unlock`.

## Left behind
- The free-ID iFizBox copy now holds the new free certificate (valid, serial from 2026-12-11) in place of the
  revoked one. The "iFizBox Website" certificate on the spare Apple ID is revoked: if LiveContainer was signed with it,
  LiveContainer's own signature may stop working at its next check.
- The LiveContainer on the phone is the older install (not reinstalled).

## Next
Install LiveContainer again through the page (Install IPAs > the LiveContainer IPA, with the free Apple ID signed in),
import the same certificate, then install the guest and run it. Not queued as its own task: the whole chain depends on
the first step working on a phone that other tasks also use.

## Not verified
- Everything the task asked: a guest registering with TXT keys, and the "Pair with <name>" row for it. Blocked by the
  guest not running (above).
- That LiveContainer's own certificate differs from the imported one (not read: the installed app's profile is not
  readable over USB file access).
- Whether Apple's Certificate Limit revoke broke LiveContainer's own signature.
