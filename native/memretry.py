#!/usr/bin/env python3
"""memretry.py CMD...: run a compiler, and run it again if it was killed for memory.

agent-runner ends its biggest process (SIGKILL) while the machine has less than 4 GB available, and that is often
build.sh's swiftc (about 1.1 GB), whatever else took the memory. That says nothing about the code, so the native
build waits until there is room and compiles again. Retries take a machine-wide lock: killed builds of several
checkouts go one at a time, not all at once into the same shortage. Any other failure is passed on at once.
Stdlib only.
"""
import fcntl
import os
import subprocess
import sys
import time

RETRIES = 3
# agent-runner's floor (4 GB) and the compile on top of it, with some room
NEED_GB = 6.0
# after this long with less than NEED_GB, try anyway: the guard only ends a process while under 4 GB
WAIT_S = 600
LOCK = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "ifizbox-build.lock")


def available_gb() -> float:
    """MemAvailable in GB; infinite where /proc doesn't say (nothing to wait for then)."""
    try:
        with open("/proc/meminfo") as f:
            return next(int(line.split()[1]) for line in f if line.startswith("MemAvailable:")) / 1024**2
    except (OSError, StopIteration):
        return float("inf")


def attempt(argv) -> tuple[int, bool]:
    """Runs argv, its stderr passed through: (exit code, whether it or a child of it was SIGKILLed). swiftc's driver
    exits 1 when its frontend is killed, and says so on stderr."""
    killed = False
    with subprocess.Popen(argv, stderr=subprocess.PIPE) as p:
        for line in p.stderr:
            killed = killed or b"failed due to signal 9" in line
            sys.stderr.buffer.write(line)
            sys.stderr.flush()
    rc = 128 - p.returncode if p.returncode < 0 else p.returncode
    return rc, rc != 0 and (killed or p.returncode == -9)


def run(argv, *, attempt=attempt, available=available_gb, clock=time.monotonic, sleep=time.sleep, lock=LOCK) -> int:
    rc, killed = attempt(argv)
    if not killed:
        return rc
    os.makedirs(os.path.dirname(lock), exist_ok=True)
    with open(lock, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        for n in range(1, RETRIES + 1):
            print(f"memretry: killed for memory; waiting for {NEED_GB:.0f} GB available, then retry {n}/{RETRIES}",
                  file=sys.stderr, flush=True)
            deadline = clock() + WAIT_S
            while available() < NEED_GB and clock() < deadline:
                sleep(5)
            rc, killed = attempt(argv)
            if not killed:
                return rc
    print(f"memretry: still killed after {RETRIES} retries: the machine has no memory for this build", file=sys.stderr)
    return rc


if __name__ == "__main__":
    sys.exit(run(sys.argv[1:]))
