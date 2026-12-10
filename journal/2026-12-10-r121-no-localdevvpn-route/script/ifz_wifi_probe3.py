"""R121 probe 3, run inside a-Shell: send the RPPairing handshake to the RemotePairing port on each address given
(default: own Wi-Fi address, 127.0.0.1, ::1; or `python3 ifz_wifi_probe3.py 10.7.0.1` as the LocalDevVPN control) and
print what comes back."""
import os, sys, socket, time
sys.path.insert(0, os.path.expanduser("~/Documents/.baristore/app"))
from baristore.device import rppairing
out = open(os.path.expanduser("~/Documents/r121-probe3.txt"), "w")
def p(*a):
    s = " ".join(str(x) for x in a); print(s); out.write(s + "\n"); out.flush()
ip = os.popen("ifconfig en0").read().split("inet ")[1].split()[0]
hosts = sys.argv[1:] or [ip, "127.0.0.1", "::1"]
for host in hosts:
    fam = socket.AF_INET6 if ":" in host else socket.AF_INET
    for port in (49152,):
        s = socket.socket(fam, socket.SOCK_STREAM); s.settimeout(3)
        t = time.time()
        try:
            s.connect((host, port))
            p(host, port, "connected %.2fs" % (time.time() - t), "from", s.getsockname()[:2])
            s.sendall(rppairing.frame({"message": {"plain": {"_0": rppairing.handshake()}}, "originatedBy": "host", "sequenceNumber": 0}))
            s.settimeout(4)
            data = b""
            try:
                while len(data) < 400:
                    c = s.recv(400)
                    if not c:
                        p("  peer closed after", len(data), "bytes", "%.2fs" % (time.time() - t)); break
                    data += c
            except Exception as e:
                p("  read:", type(e).__name__, e)
            p("  got", len(data), "bytes:", data[:140])
        except OSError as e:
            p(host, port, "failed", type(e).__name__, e)
        s.close()
p("done")
