# The Pair with row: advert path, not packet shape

Research only. 2026-12-11. iPhone 15 Pro, iOS 27.0.1, Settings > Privacy & Security > Developer Mode. Desktop and phone on the same Wi-Fi. Full notes, scripts and logs: [journal/2026-12-11-R136-pair-row-advert-shape](../../journal/2026-12-11-R136-pair-row-advert-shape/README.md). Builds on R132 (iFizBox's advert capture) and R115 (a-Shell's first advert script).

## Result
A multicast advert always gives the "Pair with" row (any name, either packet shape), and a unicast one did not in this state. iFizBox's row works because iFizBox registers the service with the system's mDNSResponder (DNSServiceRegister, with the types listed in its Info.plist NSBonjourServices), and mDNSResponder multicasts it. a-Shell can do neither: its multicast send fails with Errno 65 and DNSServiceRegister returns NoAuth, and its Info.plist has no NSBonjourServices and no multicast entitlement (the entitlement as the cause of Errno 65 is inferred from Apple's rule, not shown). The packet's shape does not matter. The "row for a non-iFizBox name" check was met by a desktop sender standing in for a multicast-capable app, not by a-Shell, which cannot send multicast. Unicast rows did show in earlier runs (before a first pairing), so unicast is not impossible, only unreliable.

## Packets
- iFizBox (R132): 380 B multicast by mDNSResponder, 4 answers and 4 additional records, TTL 4500.
- R115's script: 498 B, 4 answers and no additional records, TTL 120, one unicast datagram to the phone. (The rebuilds here are 496 B and 486 B only because the test names and IP addresses are shorter; the rebuilt iFizBox shape is 855 B instead of 380 B because it has no name compression.)

## Tests
- iFizBox's shape rebuilt (855 B) by multicast from the desktop: the row appeared within about 10 s ([r136-multicast-row](../../journal/2026-12-11-R136-pair-row-advert-shape/shots/r136-multicast-row.png)).
- The same packet by unicast to the phone's port 5353, 150 s: no row ([r136-unicast-no-row-2min](../../journal/2026-12-11-R136-pair-row-advert-shape/shots/r136-unicast-no-row-2min.png)).
- R115's old shape by multicast: the row appeared ([r136-multicast-old-shape-row](../../journal/2026-12-11-R136-pair-row-advert-shape/shots/r136-multicast-old-shape-row.png)).
- From a-Shell, sendto 224.0.0.251:5353 fails at once with `OSError: [Errno 65] No route to host` ([r136-ashell-multicast-errno65](../../journal/2026-12-11-R136-pair-row-advert-shape/shots/r136-ashell-multicast-errno65.png)). Unicast sends return no error; the desktop did not see them, probably because of its firewall.
- From a-Shell, DNSServiceRegister returns -65555 (kDNSServiceErr_NoAuth) for `_remotepairing-pairable-host._tcp` and for `_http._tcp` ([r136-ashell-dnssd-noauth](../../journal/2026-12-11-R136-pair-row-advert-shape/shots/r136-ashell-dnssd-noauth.png)).

## Apps that list the type
On this phone, iFizBox, Open Minis (com.openminis.app) and LiveContainer (com.kdt.livecontainer.4549VNVVAG) list `_remotepairing-pairable-host._tcp` in NSBonjourServices. a-Shell, LocalDevVPN and PartyBoard do not. A guest app inside LiveContainer could register the service; a-Shell cannot.

## Consequence
A Phone Setup flow that pairs from a-Shell with a Python advert is not reliable and cannot be made to match iFizBox's path. The row needs an app that lists the type and registers it with mDNSResponder: a LiveContainer guest, Open Minis, or iFizBox itself.

## Open
- Why unicast rows showed before the first pairing (R117, R115) but not after, and not after R132's network reset. The unicast test here ran with iFizBox paired; R132's ran unpaired. Neither showed a row.
- Unicast from a source other than the desktop or a-Shell.
- A registered service from LiveContainer or Open Minis giving a row for a name that is not iFizBox (follow-up filed).
- Whether a second phone or iOS version behaves the same.
