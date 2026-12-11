# R132 Reset Network Settings on the iPhone 15 Pro, then R131's first-pairing chain

Research only. 2026-12-11. iPhone 15 Pro, iOS 27.0.1, a-Shell 2.4.0. Go-ahead for the reset: the user, 2026-12-11 (task text). Findings copy: docs/research/R132-reset-network-pair-row.md.

## Result in one line
The reset did not bring the a-Shell "Pair with" row back, not for our advert and not for BariStore's own. iFizBox's own row shows within seconds, and iFizBox is paired again. The rest of R131's chain was not run: it needs that row. Follow-up: R136 (compare the adverts).

## Before the reset
- Wi-Fi `Hayden` (secured). Settings > Wi-Fi > (i) > Password showed the password with no passcode or Face ID prompt, so WDA can read it. It was kept only in a session scratch file, not here ([shots/r132-wifi.png](shots/r132-wifi.png) shows the name only).
- No passcode, Developer Mode on, Clash and LocalDevVPN installed and off.

## The reset
Settings > General > Transfer or Reset iPhone > Reset > Reset Network Settings > confirm ([r132-d](shots/r132-d.png), [r132-e](shots/r132-e.png)). The phone restarted at once.

## After the reset
- It also removed this desktop's trust and iFizBox's pairing: every lockdown call failed with `InvalidHostID`; `ios pair` asked for the Trust prompt. A person tapped Trust (about 13:10); `ios info` worked again.
- Wi-Fi was not connected (no saved networks). WDA rejoined `Hayden` by typing the password ([r132-n](shots/r132-n.png)). First try typed the network name by mistake: "Incorrect password"; the second was right.
- LocalDevVPN started with no extra prompt. a-Shell kept its Local Network permission (all 5 apps allowed). go-ios (`ios info/list/apps`) and WDA (taps, shots, typing) work again.

## Test 1: our own advert (ifz_advert.py "R132")
500 s with the silent-WAV keep-alive, LocalDevVPN on, phone at 192.168.0.122. The log shows 180 sends, 13:51 to 13:59. After about 3 min on Developer Mode (page re-entered) no row: [r132-z](shots/r132-z.png).

## Test 2: control, BariStore's own flow
Start again, Start pairing, PiP "Tap Pair with BariStore", Developer Mode opened and re-opened. No row after about 3 min: [r132-aj](shots/r132-aj.png). BariStore showed it once on 2026-12-10, so the reset is not what brings it back. "Start again" forgot BariStore's old pairing record.

## Test 3: iFizBox itself
- Installation & Signing > Check Connection: Pairing Lost ([r132-aq](shots/r132-aq.png)); Fix shows a 6-digit code ([r132-ar](shots/r132-ar.png)).
- Developer Mode showed "Pair with iFizBox" within seconds ([r132-au](shots/r132-au.png)). Pair, type the code, Paired Devices > iFizBox, the app says Paired ([r132-bc](shots/r132-bc.png)).
- Done twice; the second time (after Forget Pairing, new code) a desktop listener on UDP 5353 captured the advert: [ifizbox-advert-capture.txt](shots/ifizbox-advert-capture.txt). 380 bytes, `_remotepairing-pairable-host._tcp`, TXT authTag, `flags=1`, identifier, `minVer=17`, `model=Mac17,7`, sent by multicast, and the phone multicasts its own queries. Ours is one 498-byte unicast datagram. So the phone can show the row; what differs is the advert path, not the phone state.

## Next reset (not recommended yet)
Reset Location & Privacy: clears trusted computers (a person taps Trust again) and the Local Network answers (a-Shell asks again). Then Reset All Settings (no data lost). The row works for iFizBox, so compare the advert first (R136).

## Left on the phone
Wi-Fi `Hayden` joined; iFizBox paired again, iFizBox VPN on; LocalDevVPN disconnected as at the start; a-Shell Documents back to `bin`, `r115.log`, `.baristore` (my script and WAV removed); BariStore has no pairing record; Developer Mode on; rig lock released.

## Not verified
- R131's chain after step 1 (pair-setup, Clash route, LiveContainer signed with the spare Apple ID, Lite as a guest): needs the a-Shell row.
- That a second reset would bring the a-Shell row back.
- Whether the a-Shell row returns by itself later.
- An install through iFizBox's VPN after re-pairing (Check Connection shown, no install run).
