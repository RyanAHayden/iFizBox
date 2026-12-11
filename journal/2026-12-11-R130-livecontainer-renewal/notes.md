# R130 LiveContainer weekly renewal on the iPhone 15 Pro

Setup: LiveContainer 3.8.0 host (`com.kdt.livecontainer.4549VNVVAG`), iFizBox Lite from main (with the Clash words) as guest `com.ryha.ifizbox.app`, spare free Apple ID team 4549VNVVAG, Clash as the loopback, LocalDevVPN off.

## Done
- Exported the standalone's paid certificate, removed the standalone (real ID `com.ryha.ifizbox.4549VNVVAG`).
- LiveContainer then lost its JIT-less certificate; re-imported one in LiveContainer Settings > Import Certificate.
- Guest paired through Developer Mode > "Pair with iFizBox" (pairing `rp`); `idevice.verify` ok over Clash with LocalDevVPN off.
- Free Apple ID setup in the guest: stuck on "Setting Up" until a page reload; then Certificate Limit (iFizBox Website + iloader). I revoked "iFizBox Website", so the exported standalone certificate is now invalid and cannot be `signing.import`ed back. Guest certificate then serial 79226B33CDF7FA03AD9A28C881006695, valid to 2027-12-11; profile expires 2026-12-18T23:44:49Z. Host profile expiry at the start: 2026-12-18T20:50:17Z.

## Cases
| Case | Result |
|---|---|
| Phone unlocked | Not renewed. `renewHost()` (called from the page) answered `no-route`; before that the guest had no host record (`no-host`). Host expiry, guest certificate and pairing unchanged. The `livecontainer://` link opened with `ui-15 open` did not visibly navigate (shots/r130-j1.png). |
| Passcode-locked | Not run: the renew cannot start. |
| Clash stopped | Not run: the renew cannot start. |

## What failed (bugs filed: B606, B607, B608)
1. The guest's `signing.installed` lists only apps iFizBox signed, so LiveContainer installed outside it gives `no-host`.
2. Installing LiveContainer.ipa through the guest's Install IPAs on a free ID signs it as `com.ryha.ifizbox.4549VNVVAG` (the pinned profile), not its own App ID. Adding a profile for `com.kdt.livecontainer.4549VNVVAG` with `signing.addProfile` and setting the Bundle ID in Sign Options did not change it. Result: a second LiveContainer beside the real host (uninstalled again). Shot: shots/r130-h8.png.
3. Install log says "through LocalDevVPN (10.7.0.1)" on the Clash route.
4. In the guest `idevice.status` has `vpn.available` false, `tested` false, `otherVPN` true, so `iphoneSetUp` is false and the renew answers `no-route` on the Clash route.
5. Free Apple ID setup page stays on "Setting Up" after a failed first try.

## Restore
Standalone Lite (main build) reinstalled with the rig as `com.ryha.ifizbox`. Not done: re-pair, `signing.import` (certificate revoked), Ready to Install check. LiveContainer and the guest are still on the phone.

## Not verified
- Passcode-locked case, Clash-stopped case, a new host profile expiry, and the guest keeping its certificate and pairing after a real renew: the renew cannot start until B606 and B607 land.
- Re-pair and Ready to Install after the restore: not run; the standalone is installed but unpaired.
