# R129 No-computer first install, end to end (iPhone 15 Pro)

Research only. 2026-12-11. iPhone 15 Pro, iOS 27, a-Shell 2.4.0, Developer Mode on, no passcode.
The chain could not be run end to end: step 1 (pair from a-Shell) is blocked on this phone. Earlier journals
already cover every other step, so this one joins them and adds one new measurement.

## Chain, step by step

| Step | Result | Source |
|---|---|---|
| Phone state at start | Clash and LocalDevVPN installed, both off; LiveContainer 3.8.0 and iFizBox installed; BariStore paired once (R115) | `ios apps` today |
| Pair from a-Shell with our own advert | **Blocked.** No "Pair with" row, now 19 h 45 min after the pairing. [no-row-day2.png](shots/no-row-day2.png) | this run, R117, R119 |
| Forget earlier pairings | **Impossible.** BariStore's pairing is not listed in Paired Devices; no phone button removes it. Only Reset Network Settings is untried, and the person said No in R117 | R117, R119 |
| Clash with the loopback module, LocalDevVPN off | Works: pair-verify, TLS-PSK, CDTunnel, RSD, 14 apps listed | R121 |
| Install through the loopback | Not shown under the task's conditions: the install ran through LocalDevVPN (R118); through Clash only the session and app list ran (R121) | R118, R121 |
| LiveContainer signed with the spare free Apple ID, Lite as a guest | Not run: ACCESS.md has the spare ID, but its 2FA codes go to the person, and the sign-in churns its certificates; unattended there is no one to give a code | R120 |

## This run

- BariStore opened and said "Paired with iPhone" (its "Pair this device" step shows a green tick); I did not tap Start again, as that wipes its
  saved record and cannot be undone.
- Started R117's `ifz_advert.py` (name `Day2b`). First try without the audio keep-alive: the log stopped at
  10:24:55 once Settings was in front, so that run is void ([advert-suspended-no-audio.png](shots/advert-suspended-no-audio.png)).
- Second try with a silent WAV started by `play silence.wav` first: the log kept sending every 10-30 s while
  Settings was in front ([advert-live-while-in-settings.png](shots/advert-live-while-in-settings.png)). Developer
  Mode page open 45 s: no row, only iFizBox and mba's MacBook Air under Paired Devices.
- The desktop's `avahi-browse` showed nothing for the name (two 25 s tries), so the advert was checked only by the
  phone's own log, not on the wire. R119 saw it on the wire earlier.
- `play` with no file does nothing; give it a WAV. After it, swipe down to get the shell back from the player.

## Size of a Python port of tools/setup's phone path

About 3,900 lines of Python, as sized in R115: pairing side about 1,550 (announcer, host, identity, mdns, siphash,
opack, tlv8, srp 153, crypto 127), device side about 2,090 (rppairing, tls_psk, tcp, xpc, services, session), keep-alive
and code page about 300. Our Rust path is about 1,090 lines on the idevice crate. R118's install is about 45 lines
on top. No signing in the port (the site serves a signed IPA). Not started: it would only be testable after a
first pairing works.

## Answer

The first pairing is the weak link: one per phone, and the row does not return. The chain cannot be shown to work, so
no build tasks are filed. R131 (later) asks for the first-pairing test on a clean phone or after a reset.

## Left on the phone

a-Shell: my script and WAV removed (`r115.log` was already there). a-Shell restarted. BariStore record untouched.
Clash and LocalDevVPN off, as at the start. Screen locked and the phone lock released by `ui-15.sh unlock`.

## Not verified

- Pair-setup (SRP) from our own script: needs a row.
- LiveContainer signed with the spare ID and Lite as a guest: needs a 2FA code from a person.
- A Clash-route install of a real IPA.
- Whether Reset Network Settings brings the row back.
- The advert on the wire today (phone log only).
