"""R121 probe 5, run in a-Shell with a loopback VPN on (Clash + BariStore's module): open BariStore's full session
(pair-verify with the saved record, TLS-PSK, CDTunnel, RSD) and list the user apps, as an install would start."""
import os, sys, time
sys.path.insert(0, os.path.expanduser("~/Documents/.baristore/app"))
from baristore import app as app_mod
from baristore.device import services
out = open(os.path.expanduser("~/Documents/r121-probe5.txt"), "w")
def p(*a):
    s = " ".join(str(x) for x in a); print(s); out.write(s + "\n"); out.flush()
store = app_mod.App()
t = time.time()
try:
    s = store.device()
    p("session OK in %.1fs" % (time.time() - t), s.properties.get("DeviceName"), s.properties.get("ProductType"), s.properties.get("OSVersion"))
    apps = services.installed_apps(s)
    p("user apps:", len(apps), [a.get("CFBundleIdentifier") for a in apps][:6])
except Exception as e:
    p("FAILED after %.1fs" % (time.time() - t), type(e).__name__, e)
p("done")
os._exit(0)
