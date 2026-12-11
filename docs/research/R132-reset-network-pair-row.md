# Reset Network Settings on the iPhone 15 Pro: the pairing row

Research only. 2026-12-11. iPhone 15 Pro, iOS 27.0.1, a-Shell 2.4.0.

## Before the reset
- Wi-Fi joined to a secured network. Settings > Wi-Fi > (i) > Password showed the password with no passcode or Face ID prompt, so WDA could read it. The Wi-Fi shot (r132-wifi.png) shows the network name only.
- No passcode, Developer Mode on, Clash and LocalDevVPN installed and off.
- The reset also removes saved VPN configurations. They are re-created on their next start.

## The reset
Settings > General > Transfer or Reset iPhone > Reset > Reset Network Settings > confirm (menu shot r132-d.png, confirm shot r132-e.png). The phone restarted at once.

## After the reset
- Reset Network Settings removed this desktop's trust and iFizBox's pairing. Every lockdown call failed with `InvalidHostID`, and `ios pair` asked for the Trust prompt. A person tapped Trust on the phone; then `ios info` worked again.
- Wi-Fi: the network was not connected after the reset (no saved networks). WDA rejoined it by typing the password. The first try typed the network name by mistake ("Incorrect password"); the second try was right.
- LocalDevVPN started with no extra prompt. Its VPN configuration was re-created silently.
- a-Shell kept its Local Network permission (all 5 apps still allowed).
- go-ios (`ios info`, `ios list`, `ios apps`) and WDA (taps, screenshots, typing) worked again.

## Test 1: our advert, no row
A test advert script (500 s, silent-WAV audio keep-alive, LocalDevVPN connected, phone at 192.168.0.122). The log shows 180 sends over about 8 minutes. After about 3 minutes on Settings > Privacy & Security > Developer Mode (page re-entered), there was no "Pair with" row for a-Shell (shot r132-z.png).

## Test 2: control, another app's own flow, no row
The other app's own flow (Start again, Start pairing, PiP "Tap Pair with" the app, Developer Mode page opened and re-opened). No row after about 3 minutes (shot r132-aj.png). So the reset did not bring the a-Shell row back, even for an app that showed it once on 2026-12-10. "Start again" forgot that app's earlier pairing record.

## Test 3: iFizBox pairs and the row appears
- Installation & Signing > Check Connection said Pairing Lost (shot r132-aq.png). Fix showed a 6-digit code (shot r132-ar.png).
- The Developer Mode page showed "Pair with iFizBox" within seconds (shot r132-au.png).
- Pair, then typing the code, gave Paired Devices > iFizBox; the app showed Paired (shot r132-bc.png).
- Done twice. The second time was after Forget Pairing and a new code, to capture the advert.

## Advert capture
A desktop listener on UDP 5353 saw the phone multicast iFizBox's advert (ifizbox-advert-capture.txt): 380 bytes, service `_remotepairing-pairable-host._tcp`, TXT `authTag`, `flags=1`, `identifier`, `minVer=17`, `model=Mac17,7`, plus the phone's own multicast queries. Our script sends one 498-byte unicast datagram instead. So the phone can show the row; what differs is the advert path, not the phone state.

## Not done
The first-pairing chain after step one (pair-setup, Clash route, LiveContainer signed with a spare Apple ID, Lite as a guest) was not run. It needs the a-Shell row.

## Next reset (not recommended yet)
- Reset Location & Privacy clears trusted computers again, so a person must tap Trust. It also clears Local Network and other privacy answers, so a-Shell asks again.
- Reset All Settings after that loses no data.
- Neither is recommended yet. The row works for iFizBox, so compare the advert first.

## Not verified
- Whether a second reset would help.
- Whether the a-Shell row comes back by itself later.
- The first-pairing chain after step one (pair-setup, Clash route, LiveContainer signed with a spare Apple ID, Lite as a guest).
- iFizBox install through its VPN after re-pairing (Check Connection shown; no install run).
