"""R121 probe 2, run inside a-Shell with LocalDevVPN OFF: raw connect results to the phone's own Wi-Fi address,
127.0.0.1 and ::1, for the lockdown port, RemotePairing port and a listener of our own (control)."""
import os, socket, errno
out = open(os.path.expanduser("~/Documents/r121-probe2.txt"), "w")
def p(*a):
    s = " ".join(str(x) for x in a); print(s); out.write(s + "\n"); out.flush()
ip = os.popen("ifconfig en0").read().split("inet ")[1].split()[0]
p("ip", ip)
ls = socket.socket(); ls.bind(("0.0.0.0", 0)); ls.listen(4); mine = ls.getsockname()[1]
def tryc(host, port, fam=socket.AF_INET):
    s = socket.socket(fam, socket.SOCK_STREAM); s.settimeout(3)
    e = s.connect_ex((host, port))
    got = None
    if e == 0:
        try:
            s.settimeout(1); got = s.recv(16)
        except Exception as x:
            got = type(x).__name__
    p("connect", host, port, "->", errno.errorcode.get(e, e), "local", s.getsockname() if e == 0 else "", got if got else "")
    s.close()
for host in (ip, "127.0.0.1"):
    for port in (mine, 62078, 49152):
        tryc(host, port)
tryc("::1", 62078, socket.AF_INET6)
tryc("::1", 49152, socket.AF_INET6)
p("done")
