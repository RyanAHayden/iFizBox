# R136 Pair with row: iFizBox's advert shape versus a-Shell's path

Research only. 2026-12-11. iPhone 15 Pro, iOS 27.0.1, Settings > Privacy & Security > Developer Mode. The desktop and the phone (192.168.0.122) are on the same Wi-Fi. Findings copy: docs/research/R136-pair-row-advert-shape.md. Follows R132 (its capture of iFizBox's advert) and R115 (the first a-Shell advert script).

## Result in one line
The "Pair with" row needs the advert to reach the phone by multicast. iFizBox's row works because iFizBox registers the service with the system's mDNSResponder, which multicasts it on iFizBox's behalf. a-Shell can do neither (no multicast entitlement, no NSBonjourServices in its Info.plist), so its unicast datagram does not do the same job. The shape of the packet does not matter.

## Why iFizBox's row works
- iFizBox calls DNSServiceRegister for `_remotepairing-pairable-host._tcp`. Its Info.plist lists that type (and `_remotepairing._tcp`) under NSBonjourServices. The system's mDNSResponder then sends the advert by multicast to 224.0.0.251:5353.
- iFizBox has no multicast entitlement of its own. Its multicast comes from mDNSResponder.
- a-Shell has neither piece. Its DNSServiceRegister calls fail (see test 5), and its unicast datagrams are sent by the app itself.

## Packets compared
| Sender | Size | Records | TTL | Path |
|---|---|---|---|---|
| iFizBox (R132 capture) | 380 B | 4 answers, 4 additional | 4500 | multicast by mDNSResponder |
| ifz_advert.py (R115) | 498 B | 4 answers, no additional | 120 | one unicast datagram to the phone |

The iFizBox capture: header 0x8400; TXT keys authTag, flags=1, identifier, minVer=17, model=Mac17,7, name. The R115 script's TXT also had ver=26 and name first. The phone multicasts its own queries for `_remotepairing-pairable-host._tcp`, and the script answered them when it could.

## Experiments
The shape script rebuilds iFizBox's packet (855 B here, because the name is not compressed). The desktop stands in for "a host that can multicast". The names used are not iFizBox.

Baseline: Developer Mode page, iFizBox under Paired Devices, Other Devices empty: [r136-baseline-no-row](shots/r136-baseline-no-row.png).

1. iFizBox's shape by multicast from the desktop, name R136Multi. "Pair with R136Multi" appeared within about 10 s ([r136-multicast-row](shots/r136-multicast-row.png)). The phone's query was answered by the script ([run1.log](run1.log)). After the script's goodbye (ttl 0) the row went away.
2. The same packet by unicast, from a socket bound to 5353, to 192.168.0.122:5353, name R136Uni, running 150 s. No row at 40 s and none at 115 s ([r136-unicast-no-row-2min](shots/r136-unicast-no-row-2min.png)). Other Devices stayed empty ([run2.log](run2.log)).
3. R115's old shape (496 B, ver=26, ttl 120) by multicast, name R136Old. The row appeared ([r136-multicast-old-shape-row](shots/r136-multicast-old-shape-row.png), [run3.log](run3.log)). So the size, extra keys, additional records and TTL are not what matters. The path is.
4. From a-Shell, with the packet typed into a python3 one-liner: sendto 224.0.0.251:5353 fails at once with `OSError: [Errno 65] No route to host` ([r136-ashell-multicast-errno65](shots/r136-ashell-multicast-errno65.png)), although a-Shell has Local Network permission. sendto to a LAN unicast address works: six sends of 486 B returned no error ([r136-ashell-unicast-sent-ok](shots/r136-ashell-unicast-sent-ok.png)). The desktop did not see them arrive ([listen2.log](listen2.log) holds only "listener done"). That is probably the desktop's ufw firewall, so only "no error on send" is shown.
5. From a-Shell through ctypes: DNSServiceRegister returns -65555 (kDNSServiceErr_NoAuth) for `_remotepairing-pairable-host._tcp`, and also for `_http._tcp` ([r136-ashell-dnssd-noauth](shots/r136-ashell-dnssd-noauth.png)). a-Shell's Info.plist has no NSBonjourServices (read with `ios apps`) and no multicast entitlement. iFizBox's installed Info.plist lists the two types and has no multicast entitlement either.

Installed apps on this phone that list `_remotepairing-pairable-host._tcp` in NSBonjourServices: iFizBox, Open Minis (com.openminis.app), and LiveContainer (com.kdt.livecontainer.4549VNVVAG, which also lists `_stikpairprobe._tcp`). a-Shell, LocalDevVPN, PartyBoard and others do not. So a guest app run inside LiveContainer could register the service (the R131 chain). a-Shell cannot.

## Consequence
A Phone Setup flow that pairs from a-Shell with a Python advert is not reliable, and it cannot be made to match iFizBox's path. The row needs an app that lists the type and registers it with mDNSResponder: a LiveContainer guest, Open Minis, or iFizBox itself.

## What it does not explain (open)
- Why unicast rows did show before the first pairing (R117, R115) but not after, and not after R132's network reset either. The unicast test here ran with iFizBox paired; R132's ran with it unpaired. Neither showed a row.

## Not tested
- Unicast from a source other than the desktop or a-Shell.
- The router's multicast handling. Not an issue here: multicast worked from the desktop.

## Not verified
- (a) That a-Shell's unicast packets reach the wire. The desktop's ufw blocked the check, so only "no error on send" is known.
- (b) That a service registered from LiveContainer or Open Minis gives a row for a name that is not iFizBox. Follow-up filed.
- (c) Why unicast stops working after pairing. Follow-up filed.
- (d) That a second phone or another iOS version behaves the same.

## Tooling that failed
- curl from a-Shell to the desktop hung, because ufw blocks the phone's connections to the desktop.
- Typing \x03 into a-Shell did not interrupt the hung command. a-Shell was killed with `ios kill` and reopened.
- The phone cannot fetch files from the desktop, so the packet was typed into a one-liner instead (make_oneliner.py).

## Left on the phone
- a-Shell Documents are back as before. The r136.py file was removed.
- a-Shell was restarted twice.
- The Developer Mode page is open in Settings.
- The rig lock was released by the runner's unlock.

## Left on the desktop
Nothing left running.

## Scripts (in script/)
- ifz_advert2.py: the sender. Usage `ifz_advert2.py MODE NAME SECONDS [PHONE_IP]`, MODE multicast, unicast or both; `--old-shape` sends R115's packet instead.
- make_oneliner.py: builds the typed-in a-Shell one-liner for a prebuilt advert.
- mdns_listen.py: desktop listener; prints every mDNS datagram from a given source IP on UDP 5353.
- udp_listen.py: desktop listener; prints every UDP datagram from a given source IP on a given port.

## Logs
- run1.log, run2.log, run3.log: the desktop sender runs for tests 1, 2 and 3.
- listen1.log, listen2.log: desktop listener runs. Each holds only "listener done", so no datagrams were printed.
