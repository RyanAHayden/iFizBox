# R138 Unicast "Pair with" advert against the 15 Pro, by pairing state

Research only. 2026-12-11. iPhone 15 Pro (192.168.0.122, iOS 27.0.1), Settings > Privacy & Security > Developer Mode page open, Other Devices spinner running. Desktop 192.168.0.118, same Wi-Fi. Sender: `script/ifz_advert2.py` (copy of R136's; iFizBox-shaped 853/855 B packet, source socket bound to 5353 with SO_REUSEADDR/REUSEPORT, no bind error printed). Each unicast run: 70 s, to 192.168.0.122:5353, name R138Uni, shot at 25 s and 60 s. Each multicast control: 40 s, 224.0.0.251:5353, name R138Multi.

## Result: state against row

| State of the phone | Unicast to 5353 | Multicast (control) |
|---|---|---|
| A. Baseline, iFizBox paired, nothing sent ([shot](shots/r138-state-A-baseline.png)) | n/a | n/a |
| B. iFizBox paired, unicast sent | **no row** at 25 s and 60 s ([25s](shots/r138-B-paired-unicast-25s.png), [60s](shots/r138-B-paired-unicast-60s.png)); log [runB.log](runB.log) | **row** "Pair with R138Multi" at 25 s ([shot](shots/r138-B-paired-multicast-25s.png)) |
| C. After Unpair This Device (nothing paired; Paired Devices section gone) | **no row** at 25 s and 60 s ([25s](shots/r138-C-unicast-25s.png), [60s](shots/r138-C-unicast-60s.png)); log [runC.log](runC.log) | **row** at 25 s ([shot](shots/r138-C-multicast-25s.png)) |
| D. Nothing paired, iFizBox app itself (its own mDNSResponder registration) | n/a | **row** "Pair with iFizBox" within seconds of opening its Pairing page ([shot](shots/r138-s1.png)) |

"Nothing paired" is state C. The phone's own list was empty (the Paired Devices section went away). A phone that was never paired at all could not be made here without erasing it, so R117's "before a first pairing" state is only approximated by C.

## What this says
- A unicast advert to 5353 shows no row in either state tested. It does not matter whether iFizBox is paired. So the pairing state is not the switch R136 suspected. R132 (unpaired after a network reset) and R136 (paired) both agree with this.
- The same packet by multicast shows a row in both states, so the rig, the packet and the page were working each time.
- R117's unicast rows before a first pairing were therefore not caused by "nothing paired" alone. It stays unexplained. Candidates that this run could not separate: the phone had a recently seen multicast of the same identity (cache), the first-time Local Network state of the sender, or an older iOS point release. None is tested.
- One difference in the logs: in B the sender's log shows the phone's multicast query being seen (15:32:42, "phone query 57"); in C and in the multicast control no phone query line was printed. The sender only prints queries naming the service or the run's identifier, so this is a weak hint, not a finding.

## Restore
After state C, iFizBox's pairing was put back: iFizBox > Settings > Installation & Signing > This iPhone > 1. Pair This iPhone (Allow Local Network), then Settings showed "Pair with iFizBox" (advertised by the app itself), Pair, and typed the 6-digit code. Settings lists iFizBox under Paired Devices again ([shot](shots/r138-s4.png)).

## Not verified
- A phone never paired at all (R117's state): cannot be recreated without erasing the phone. Tried: Unpair This Device (state C).
- That the app's This iPhone page reports Ready again: the code was accepted and Settings shows the pairing, but Test Connection (step 4) was not rerun. Before the run the app's page was not opened, so its earlier setup state (it showed "Not Set Up" after the unpair; the Clash route was the one selected) is not known.
- Source of each unicast datagram on the wire: no capture (desktop ufw); only "sent without error".
- iOS 27 asked again for Local Network permission for iFizBox on the Pairing page; I tapped Allow. Whether it was reset by the unpair or earlier is unknown.

## Left on the phone
iFizBox paired again with a new pairing code. iFizBox is in the foreground; the rig lock is released (`ui-15.sh unlock`).

## Tooling notes
- `prefs:` URLs are refused (LSApplicationWorkspaceErrorDomain 115); search for "Developer Mode" finds nothing; "Privacy" search then Privacy & Security, then scroll, gets there.
- The pairing code field is hidden: after tapping Pair in the dialog, typing the six digits with `ui-15.sh type` works.
