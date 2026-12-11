# R130: weekly LiveContainer renewal on the iPhone 15 Pro

Result: partial. The setup got as far as Lite installed as a guest in LiveContainer; none of the renewal cases ran,
because the guest cannot start while the standalone iFizBox is installed.

## Done (2026-12-11)

- `ui-15.sh up` first failed: a stale `WebDriverAgentRunner-Runner` (pid 1122) was still listed by `ios ps`, so the script
  never started a new runner. `ios kill --pid=1122`, then `up` worked. (`up` greps `ios ps` for the name.)
- LiveContainer 3.8.0 (from T109/T112) would not launch: "Untrusted Developer" for the spare free Apple ID. Trusted it in
  Settings > General > VPN & Device Management > Allow. It then opened ("My Apps", empty).
- Built the Lite IPA from this branch (`SWIFT_TOOLCHAIN`/`IOS_SDK` from ~/.local/share, `make -C native ipa`, about 5 min),
  put it in iFizBox's Documents with afcclient, and installed it in LiveContainer: + > Install IPA File > On My iPhone >
  iFizBox > LiteGuest.ipa. It shows as "iFizBox 1.4.8 - com.ryha.ifizbox" ([shots/r130-inst2.png](shots/r130-inst2.png)).
- Run on the guest: LiveContainer asks "LiveContainer wants to open iFizBox" ([shots/r130-run.png](shots/r130-run.png)).
  The standalone iFizBox (same bundle ID `com.ryha.ifizbox`, rig-installed with the paid certificate and the pairing)
  is installed, and LiveContainer hands over to that copy instead of running the guest.

## Why I stopped

Running Lite as a guest needs the standalone copy gone. Deleting it removes the 15 Pro's paid certificate, its pairing and
its Keychain items, which other tasks rely on (restorable: export with `signing.export` first, see the cert-swap note).
That is a person's call, so I did not delete it.

## Cases (none run)

| Case | Result |
|---|---|
| Host gets a new profile expiry after the renew link | Not run |
| Guest keeps its certificate and pairing (F515) | Not run |
| Phone unlocked | Not run |
| Passcode-locked (runs at next unlock, R124) | Not run |
| Clash stopped: what the guest shows | Not run |

## Still needed after the standalone copy is gone

1. Free Apple ID sign-in in the guest (the 2FA code arrives as an alert on the phone). T111 saw Apple answer 504 after
   several attempts that day; keep attempts few.
2. Pair the guest (Developer Mode > Pair with iFizBox), with Clash and its loopback module on (LocalDevVPN off). The
   phone's Wi-Fi is "Not Connected" right now (cellular only); note that when judging the route.
3. Create the Shortcuts automation from docs/shortcuts.md (Open URLs with the base64 `renew-host` link) and run it per case.

## Left behind on the phone

- The spare free Apple ID is trusted in VPN & Device Management (LiveContainer needs it to start).
- LiveContainer has the Lite guest installed (not signed in, not paired).
- The standalone iFizBox is untouched; the pushed LiteGuest.ipa was removed from its Documents.

## Not verified

All five cases above, for the reason under "Why I stopped". Not tried: a per-app LiveContainer setting that would run
the guest next to the native copy (none shown in the Run flow; the app's long-press menu was not reached).
