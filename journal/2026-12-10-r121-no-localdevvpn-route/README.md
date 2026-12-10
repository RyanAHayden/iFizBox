# R121 No-computer install without LocalDevVPN

Research only. 2026-12-10. Phone: iPhone 15 Pro, iOS 27.0.1, a-Shell 2.4.0.

## Desk findings (before any phone time)

- App Store lookup by bundle ID `com.jkcoxson.LocalDevVPN`, country us: 0 results. Gone.
- (c) `IPA Installer: Dev Utility` (id 6765753853, bundle `yaraven.IPA-installer`, Yaroslav Vorona, v1.3, free with a
  subscription): its own description says it installs through `itms-services` only, for developer, enterprise and ad
  hoc signed IPAs that already carry a valid profile and trusted certificate, "no scripting engines". It gives no
  loopback route and no signing, so it is no route to RemotePairing for a free Apple ID. Not installed or tried.
- What BariStore (barismd, HEAD cloned 2026-12-10) now tells users (`docs/how-it-works.md`, `device/session.py`):
  LocalDevVPN left the App Store; the same job is a proxy app with a rule for `10.7.0.1` that hands packets back:
  **Clash - Rule Based Proxy** (id 6794257189, `com.hako.network`, free, v1.0.20, 2026-12-07) with BariStore's Surge
  module `docs/loopback.sgmodule` (`tun-included-routes = %INSERT% 10.7.0.1/32`, `[IP Rewrite] 10.7.0.1 = reflect`);
  Surge, Loon ($7.99), Shadowrocket ($2.99), Quantumult X have the same `reflect`; sing-box/mihomo apps **Karing**
  (id 6472431552) and **Clash Mi** (id 6744321968), both free, have `loopback-address` (TCP only).
  So route (b) already exists as shipped apps; no reflector in a-Shell is needed, a proxy app's own rule is the
  reflector. Installed proxy apps ship their own Network Extension, so they work with a free profile on our side.

AltLoad: the App Store has no app of that name (search, country us) and github.com/AltLoad/AltLoad has no README, so
what it tells users could not be read; BariStore's own docs (above) are the only source found. Route (b) as the task
words it (WireGuard or OpenVPN Connect pointed at an a-Shell reflector) was replaced by Clash's own rule and is untried.

## What I did on the phone

- (a) Own-address probes, from a-Shell Python (BariStore used as a library). Scripts: `script/ifz_wifi_probe.py`,
  `probe2`, `probe3`, `probe4`. Shot: `shots/own-address-reset.png`.
- (b) Installed the free App Store app "Clash - Rule Based Proxy" (id 6794257189, v1.0.20) with Get, Install, no
  password prompt. Opened `clash://install-module?url=https://barismd.github.io/BariStore/loopback.sgmodule`, tapped
  Add (module "BariStore loopback", 2 entries, on), tapped START, and allowed the VPN configuration prompt. Clash showed
  STOP/Connected. Shots: `shots/clash-module-added.png`, `shots/clash-running.png`.
  With LocalDevVPN off, the a-Shell connect to 10.7.0.1:49152 went through and the RPPairing handshake got the device's
  reply (`shots/clash-handshake-answered.png`). BariStore's full session (pair-verify with the saved record, TLS-PSK,
  CDTunnel, RSD) opened and listed 14 user apps through it (`script/ifz_session_probe.py`).
- No profile or proxy nodes were needed: Clash starts with 0 proxies and the module's 2 rules.

## Results

| Check | Result |
|-------|--------|
| Own Wi-Fi IP 192.168.0.194, port 49152 | TCP accepts; the service resets (ECONNRESET) once the RPPairing handshake is sent |
| 127.0.0.1 and ::1, port 49152 | TCP accepts; same reset on handshake |
| Bind to own IP, or IP_BOUND_IF en0 | Same reset |
| Unicast mDNS question to own Wi-Fi IP | Returns port 49152 |
| Lockdown 62078 on any own address | connect fails EPERM (blocked for the app, not refused) |
| Control: LocalDevVPN on, 10.7.0.1:49152 | Handshake answered (source 10.7.1.1) |
| Clash + loopback module, LocalDevVPN off, 10.7.0.1:49152 | Connect from source 198.18.0.1; handshake answered |
| BariStore session through Clash | Pair-verify, TLS-PSK, CDTunnel, RSD open; 14 user apps listed |

Reading: the service drops connections that originate on the phone itself. Only a packet that arrives from the tunnel
interface is served.

## What worked

- Clash - Rule Based Proxy with BariStore's `loopback.sgmodule` gives the RemotePairing service a working route from
  the phone, with no LocalDevVPN and no computer.
- Clash is an App Store app with its own VPN entitlement, so the free-profile iFizBox needs no Network Extension of its
  own.
- Recommendation: replace LocalDevVPN with Clash plus BariStore's loopback module.

## What did not

- Route (a), the phone's own addresses (Wi-Fi IP, loopback, bound sockets), is a dead end: reset on every variant.
- WireGuard and OpenVPN Connect were not tried: neither reflects packets without a peer that swaps source and
  destination. A reflector peer in a-Shell on 127.0.0.1 was not built, because Clash's own rule does that job.
- a-Shell does not accept `;`, so one command per line.
- `afcclient --documents` paths need the `Documents/` prefix.

## Follow-ups filed

- F514: Connect Through and Installation page wording and detection, for a loopback VPN other than LocalDevVPN.
- F515: Phone Setup text in tools/setup.
- R122: a real install with the spare free Apple ID through Clash.

## Left behind

- Clash stays installed on the phone with the loopback module added (VPN configuration allowed), and is stopped
  (`shots/clash-stopped.png`).
- LocalDevVPN is disconnected, as at the start.
- Probe scripts and result files are removed from a-Shell's Documents.
- UI lock released.

## Not verified

- An actual IPA install through Clash. The install itself ran through the LocalDevVPN loopback in an earlier research
  task, on the same tunnel; here only the session and app list were checked over the Clash route.
- A free Apple ID sign-in (needs 2FA and churns certificates).
- Pairing a fresh phone through Clash. The pairing row and advert come over Wi-Fi mDNS, independent of the VPN, and the
  saved record was reused.
- Karing, Clash Mi, Surge, Shadowrocket.
- Whether Clash keeps running while a-Shell is backgrounded for long (it stayed on during minutes of testing).
- Mobile data. Passcode phones.
