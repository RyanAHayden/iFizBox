"""R121 probe 4, run in a-Shell with LocalDevVPN OFF: force the connection out of en0 (IP_BOUND_IF) to the phone's own
Wi-Fi address, then send the RPPairing handshake."""
import os, sys, socket, time
sys.path.insert(0, os.path.expanduser("~/Documents/.baristore/app"))
from baristore.device import rppairing
out = open(os.path.expanduser("~/Documents/r121-probe4.txt"), "w")
def p(*a):
    s = " ".join(str(x) for x in a); print(s); out.write(s + "\n"); out.flush()
ip = os.popen("ifconfig en0").read().split("inet ")[1].split()[0]
idx = socket.if_nametoindex("en0")
for label, setup in (("IP_BOUND_IF en0", lambda s: s.setsockopt(socket.IPPROTO_IP, 25, idx)),
                     ("bind own ip", lambda s: s.bind((ip, 0)))):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM); s.settimeout(3)
    try:
        setup(s); s.connect((ip, 49152))
        p(label, "connected from", s.getsockname())
        s.sendall(rppairing.frame({"message": {"plain": {"_0": rppairing.handshake()}}, "originatedBy": "host", "sequenceNumber": 0}))
        s.settimeout(4)
        d = s.recv(200)
        p("  got", len(d), d[:60])
    except OSError as e:
        p(label, "->", type(e).__name__, e)
    s.close()
p("done")
