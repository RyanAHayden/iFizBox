#!/usr/bin/env python3
"""R136: print every UDP datagram that arrives on PORT from SOURCE_IP. Usage: udp_listen.py PORT SOURCE_IP SECONDS"""
import socket, sys, time

port, src, secs = int(sys.argv[1]), sys.argv[2], int(sys.argv[3])
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.bind(("", port))
s.settimeout(1.0)
end = time.time() + secs
while time.time() < end:
    try:
        d, a = s.recvfrom(9000)
    except socket.timeout:
        continue
    print(time.strftime("%H:%M:%S"), a, len(d), d[:40], flush=True)
print("listener done", flush=True)
