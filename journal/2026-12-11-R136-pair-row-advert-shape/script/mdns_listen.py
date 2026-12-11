#!/usr/bin/env python3
"""R136: print (time, source, length, first 60 bytes) of every mDNS datagram a source IP sends to UDP 5353 on this
machine, multicast group joined. Usage: mdns_listen.py SOURCE_IP SECONDS"""
import socket, sys, time

src, secs = sys.argv[1], int(sys.argv[2])
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
s.bind(("", 5353))
s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton("224.0.0.251") + socket.inet_aton("0.0.0.0"))
s.settimeout(1.0)
end = time.time() + secs
while time.time() < end:
    try:
        d, a = s.recvfrom(9000)
    except socket.timeout:
        continue
    if a[0] == src and b"R136" in d:
        print(time.strftime("%H:%M:%S"), a, len(d), d[:60], flush=True)
print("listener done", flush=True)
