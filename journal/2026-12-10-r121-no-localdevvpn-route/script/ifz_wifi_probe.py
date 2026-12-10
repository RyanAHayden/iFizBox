"""R121 probe, run inside a-Shell with LocalDevVPN OFF: can the phone reach its own lockdown / RemotePairing service
through its own Wi-Fi address? Uses BariStore (installed in a-Shell) as a library. Writes r121/probe.txt too."""
import os, sys, socket, time
sys.path.insert(0, os.path.expanduser("~/Documents/.baristore/app"))
from baristore.device import session
from baristore.pairing import netinfo

out = open(os.path.expanduser("~/Documents/r121-probe.txt"), "w")
def p(*a):
    s = " ".join(str(x) for x in a)
    print(s); out.write(s + "\n"); out.flush()

info = netinfo.discover()
p("wifi:", info["wifi"], "vpn:", info["vpn"])
ip = info["wifi"]["addr"]
for port in (62078,):
    t = time.time()
    try:
        s = socket.create_connection((ip, port), timeout=3)
        p("lockdown connect OK", ip, port, "local", s.getsockname(), "%.2fs" % (time.time() - t))
        s.close()
    except OSError as e:
        p("lockdown connect failed", ip, port, type(e).__name__, e)
adv = session.advertised_ports()
p("advertised ports:", adv)
for port in adv + [49152]:
    p("knock", ip, port, session.knock(ip, port, 3))
if "sweep" in sys.argv:
    session.LOOPBACK = ip
    t = time.time()
    try:
        found = session._sweep(list(range(49152, 65536)), lambda pct: None)
        p("sweep found", found, "%.0fs" % (time.time() - t))
    except Exception as e:
        p("sweep error", type(e).__name__, e)
p("done")
