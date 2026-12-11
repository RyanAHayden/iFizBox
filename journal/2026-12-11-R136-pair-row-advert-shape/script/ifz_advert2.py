#!/usr/bin/env python3
"""R136 experiment: send a "Pair with <name>" advert shaped like iFizBox's own (R132 capture), by multicast or unicast.

Own code, stdlib only (the siphash is the one from R115's ifz_advert.py).
Shape copied from journal 2026-12-11-R132 shots/ifizbox-advert-capture.txt (iFizBox, DNSServiceRegister, 380 B):
 header 0x8400, answers + additional records; TXT keys authTag, flags=1, identifier, minVer=17, model=Mac17,7, name;
 TXT/SRV/A are cache-flush (0x8001), TTL 4500 for service records, 120 for the host's A.
Usage: ifz_advert2.py MODE NAME SECONDS [PHONE_IP]
  MODE: multicast (224.0.0.251:5353, also answers the phone's queries by multicast)
        unicast   (PHONE_IP:5353, one datagram like R115's)
        both      (both of the above)
  --old-shape after MODE sends R115's 4-answer/no-additional packet instead (with ver=26, name first)
"""
import base64, os, random, socket, struct, sys, time, uuid

MODE, NAME, SECS = sys.argv[1], sys.argv[2], int(sys.argv[3])
PHONE = sys.argv[4] if len(sys.argv) > 4 and not sys.argv[4].startswith("--") else "192.168.0.122"
OLD = "--old-shape" in sys.argv
M = (1 << 64) - 1
SVC = "_remotepairing-pairable-host._tcp.local"


def siphash24(key, data):
    k0, k1 = struct.unpack("<QQ", key)
    v0 = k0 ^ 0x736F6D6570736575; v1 = k1 ^ 0x646F72616E646F6D
    v2 = k0 ^ 0x6C7967656E657261; v3 = k1 ^ 0x7465646279746573
    rotl = lambda x, b: ((x << b) | (x >> (64 - b))) & M

    def rnd():
        nonlocal v0, v1, v2, v3
        v0 = (v0 + v1) & M; v1 = rotl(v1, 13); v1 ^= v0; v0 = rotl(v0, 32)
        v2 = (v2 + v3) & M; v3 = rotl(v3, 16); v3 ^= v2
        v0 = (v0 + v3) & M; v3 = rotl(v3, 21); v3 ^= v0
        v2 = (v2 + v1) & M; v1 = rotl(v1, 17); v1 ^= v2; v2 = rotl(v2, 32)
    n = len(data)
    for i in range(0, n - n % 8, 8):
        m = struct.unpack_from("<Q", data, i)[0]
        v3 ^= m; rnd(); rnd(); v0 ^= m
    last = data[n - n % 8:] + b"\0" * (7 - n % 8) + bytes([n & 0xFF])
    m = struct.unpack("<Q", last)[0]
    v3 ^= m; rnd(); rnd(); v0 ^= m
    v2 ^= 0xFF
    for _ in range(4):
        rnd()
    return struct.pack("<Q", v0 ^ v1 ^ v2 ^ v3)


def dname(name):
    out = b""
    for lab in name.split("."):
        b = lab.encode()
        out += bytes([len(b)]) + b
    return out + b"\0"


def rr(owner, typ, cls, ttl, rdata):
    return dname(owner) + struct.pack(">HHIH", typ, cls, ttl, len(rdata)) + rdata


def nsec(owner, ttl, types):
    bm = bytearray(max(types) // 8 + 1)
    for t in types:
        bm[t // 8] |= 0x80 >> (t % 8)
    return rr(owner, 47, 0x8001, ttl, dname(owner) + bytes([0, len(bm)]) + bytes(bm))


def txt_rd(kv):
    return b"".join(bytes([len(s)]) + s for s in (("%s=%s" % x).encode() for x in kv))


def build(ident, irk, port, ip, host, ttl=4500):
    inst = ident + "." + SVC
    tag = base64.b64encode(siphash24(irk, ident.encode())[:6][::-1]).decode()
    if OLD:
        kv = [("name", NAME), ("identifier", ident), ("authTag", tag), ("model", "Mac17,7"), ("flags", "1"),
              ("ver", "26"), ("minVer", "17")]
        ans = [rr(SVC, 12, 1, 120, dname(inst)),
               rr(inst, 33, 0x8001, 120, struct.pack(">HHH", 0, 0, port) + dname(host)),
               rr(inst, 16, 0x8001, 120, txt_rd(kv)),
               rr(host, 1, 0x8001, 120, socket.inet_aton(ip))]
        return struct.pack(">HHHHHH", 0, 0x8400, 0, len(ans), 0, 0) + b"".join(ans)
    kv = [("authTag", tag), ("flags", "1"), ("identifier", ident), ("minVer", "17"), ("model", "Mac17,7"),
          ("name", NAME)]
    ans = [rr(inst, 16, 0x8001, ttl, txt_rd(kv)),
           rr(inst, 33, 0x8001, ttl, struct.pack(">HHH", 0, 0, port) + dname(host)),
           rr(SVC, 12, 1, ttl, dname(inst)),
           nsec(inst, ttl, [16, 33])]
    add = [rr(host, 1, 0x8001, 120, socket.inet_aton(ip)),
           nsec(host, 120, [1]),
           rr("_services._dns-sd._udp.local", 12, 1, ttl, dname(SVC)),
           nsec(host, 120, [1])]
    return struct.pack(">HHHHHH", 0, 0x8400, 0, len(ans), 0, len(add)) + b"".join(ans) + b"".join(add)


def local_ip(peer):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.connect((peer, 5353))
    ip = s.getsockname()[0]
    s.close()
    return ip


def main():
    ident = str(uuid.uuid4()).upper()
    irk = os.urandom(16)
    ip = local_ip(PHONE)
    port = random.randint(49200, 61199)
    host = "r136-%s.local" % ident[:8].lower()
    pkt = build(ident, irk, port, ip, host)
    print("name", NAME, "ident", ident, "ip", ip, "port", port, "len", len(pkt), "mode", MODE, "old" if OLD else "ifizbox-shape",
          flush=True)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    def tryopt(label, fn):  # on a-Shell some of these are refused: say which, go on
        try:
            fn()
        except OSError as e:
            print("setup", label, "failed:", e, flush=True)
    tryopt("reuse", lambda: s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1))
    tryopt("reuseport", lambda: s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1))
    tryopt("bind 5353", lambda: s.bind(("", 5353)))
    tryopt("ttl", lambda: s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255))
    tryopt("loop", lambda: s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 0))
    tryopt("join", lambda: s.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP,
                                        socket.inet_aton("224.0.0.251") + socket.inet_aton(ip)))
    tryopt("mcast if", lambda: s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(ip)))
    s.settimeout(1.0)
    end = time.time() + SECS
    nxt = 0
    sent = 0
    while time.time() < end:
        if time.time() >= nxt:
            for m, dst in (("multicast", "224.0.0.251"), ("unicast", PHONE)):
                if MODE in (m, "both"):
                    try:
                        s.sendto(pkt, (dst, 5353))
                    except OSError as e:
                        if sent % 10 == 0:
                            print(time.strftime("%H:%M:%S"), "send to", dst, "failed:", e, flush=True)
            sent += 1
            nxt = time.time() + (1 if sent < 4 else 2 if sent < 8 else 5)
        try:
            d, a = s.recvfrom(9000)
        except socket.timeout:
            continue
        if a[0] == PHONE and len(d) > 12 and d[2] & 0x80 == 0 and ident.encode() in d or (
                a[0] == PHONE and b"_remotepairing-pairable-host" in d and d[2] & 0x80 == 0):
            print(time.strftime("%H:%M:%S"), "phone query", len(d), "-> answering", flush=True)
            if MODE in ("multicast", "both"):
                s.sendto(pkt, ("224.0.0.251", 5353))
    # goodbye
    bye = build(ident, irk, port, ip, host, 0)
    for dst in (("224.0.0.251", 5353), (PHONE, 5353)):
        try:
            s.sendto(bye, dst)
        except OSError:
            pass
    print("done, sent", sent, flush=True)


if __name__ == "__main__":
    main()
