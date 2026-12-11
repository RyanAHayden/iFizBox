#!/usr/bin/env python3
"""R136: print a one-line `python3 -c` for a-Shell that sends a prebuilt advert N times by multicast or unicast.
(The phone cannot fetch files from this desktop: ufw drops its connections, so the packet is typed in.)
Usage: make_oneliner.py MODE NAME PHONE_IP COUNT [--old-shape]   MODE: multicast | unicast | both"""
import base64, os, sys, uuid

mode, name, phone, count = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
sys.argv = ["x", mode, name, "1", phone] + sys.argv[5:]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ifz_advert2 as a

ident = str(uuid.uuid4()).upper()
pkt = a.build(ident, os.urandom(16), 51234, phone, "r136-ash.local")
b = base64.b64encode(pkt).decode()
dsts = {"multicast": "['224.0.0.251']", "unicast": "['%s']" % phone, "both": "['224.0.0.251','%s']" % phone}[mode]
print("python3 -c \"import socket,base64,time;p=base64.b64decode('%s');s=socket.socket(2,2);"
      "[(s.sendto(p,(d,%s)),print('sent',d,len(p)),time.sleep(1)) for _ in range(%d) for d in %s]\""
      % (b, os.environ.get("DPORT", "5353"), count, dsts))
