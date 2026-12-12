# R137: a registered advert for a non-iFizBox name

Question: does a service registered with the system's mDNSResponder by an app whose Info.plist lists
`_remotepairing-pairable-host._tcp` give a "Pair with" row for a name that is not iFizBox? (R136: a multicast advert
does; a-Shell cannot send one.) iPhone 15 Pro, iOS 27.0.1, 2026-12-11.

## Result
Yes, from Open Minis. Its shell command `minis-bonjour advertise` (the one Phone Setup uses) registered the service
with the name `R137Test`, and Settings > Privacy & Security > Developer Mode showed **"Pair with R137Test"**
([shot](shots/r137-minis-pair-with-row.png)). The row appeared only while Open Minis kept running in the
background: the first advert, made and then left to background, showed no row after 30 s
([shot](shots/r137-minis-no-row-while-backgrounded.png)); with a silent `apple-speak` loop (volume 0) running as the
keep-alive, and the advert made again, the row showed within 12 s. Two rows showed, one per advert (the first advert
had not been withdrawn).

The row's name is the TXT `name` key, not the Bonjour instance name. The command was
`minis-bonjour advertise _remotepairing-pairable-host._tcp <uuid> <port> name=R137Test identifier=<uuid> flags=1 minVer=17 model=Mac17,7 authTag=AAAAAAAA`
(authTag is only checked when someone pairs; I did not tap the row). Any app doing the same through
DNSServiceRegister must also pass these TXT keys, not just the type.

The LiveContainer guest route did not give an answer: see below.

## LiveContainer guest: blocked, not answered
- Built a tiny app (`script/r137.m`, `script/build.sh`, clang + ld64.lld, ad hoc signed with the rig's zsign) whose
  Info.plist lists the type and which calls DNSServiceRegister("R137Test", the type). It has no TXT records yet.
- LiveContainer had no certificate (launch error "JITLess mode is required"). I exported the free-ID certificate from
  the installed free-ID iFizBox through the bridge (`signing.export`) and imported it into LiveContainer by
  `livecontainer://certificate`. It took ("Remove Certificate" showed).
- Installing the IPA as a guest worked, but Run always failed with "The app is signed with the latest certificate but
  its code signature is invalid" ([shot](shots/r137-lc-guest-signature-invalid.png)), with and without header padding.
  JIT-Less Mode Diagnose showed **Certificate Status: Revoked** ([shot](shots/r137-lc-diagnose-revoked.png)): the
  spare free ID's certificate was revoked by another task (spare Apple ID cert churn), though iFizBox's own
  `signing.status` still shows it with `revocation: null`. So the guest never ran and nothing was registered.
- Getting a fresh certificate needs a new free-ID sign-in with a 2FA code (as R120/R123); I did not do it, because the
  Open Minis route had already answered the question. A guest that registers with TXT records is the open part.

## Cleaned up
Open Minis adverts stopped (`minis-bonjour stop`), keep-alive loop killed, `apple-speak stop`. LiveContainer: guest R137
uninstalled with its data, certificate removed, `r137.ipa` deleted from its Documents. The scratch export of the
certificate was deleted. Phone is back as found.

## Not verified
- A LiveContainer guest app registering through DNSServiceRegister (blocked by the revoked free-ID certificate; needs a
  fresh certificate with a 2FA code from the phone; filed as a follow-up).
- Tapping "Pair with R137Test" (not asked; it would have started a pairing with a made-up host).
- Whether the TXT `name` alone is enough without `identifier`/`flags`/`minVer` (all were sent).
