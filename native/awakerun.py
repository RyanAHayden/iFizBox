"""subprocess.run for tests with slow children, whose time limit catches a hung child, not a slow machine.

subprocess.run's timeout is wall-clock time, and a healthy signer ran past its 600 s twice over that. Pausing
agent-runner stops (SIGSTOP) a running gate's whole process group and continues it later (T269): run() waits in
one-second steps and counts each as two seconds at most, so a stop of any length costs next to nothing. And the
run's processes are at idle priority (SCHED_IDLE), so anything else on the machine starves them of CPU (T275): a
child still using CPU, however slowly, is not hung. So the limit is on the time since the child and its descendants
last got on with their work (PROGRESS of the limit in CPU seconds: 0.6 s of 600). A child that spins is stopped
once both the time going and the CPU seconds they used are past the limit (never sooner than by the time alone: a
parallel build uses CPU seconds faster than the clock). Where /proc doesn't say what they used (not Linux), it is
the time going. Stdlib only.
"""
import os
import subprocess
import time

PROGRESS = 0.001


def _cpu_used(pid: int) -> float:
    """The CPU seconds `pid` and its descendants have used, ended ones their parent waited for included. 0 where
    /proc doesn't say (not Linux)."""
    ticks, pids = 0, [pid]
    while pids:
        p = pids.pop()
        try:
            with open(f"/proc/{p}/stat") as f:
                # after "(name)": state is field 3 of proc_pid_stat(5); utime, stime, cutime, cstime are 14 to 17
                ticks += sum(map(int, f.read().rpartition(")")[2].split()[11:15]))
            for t in os.listdir(f"/proc/{p}/task"):
                with open(f"/proc/{p}/task/{t}/children") as f:
                    pids += map(int, f.read().split())
        except (OSError, ValueError):  # it ended while we looked
            continue
    return ticks / os.sysconf("SC_CLK_TCK") if ticks else 0.0


def run(argv, limit: float, *, check: bool = False, step: float = 1.0, clock=time.monotonic, cpu=_cpu_used,
        **popen) -> subprocess.CompletedProcess:
    """subprocess.run(argv, capture_output=True, timeout=limit, **popen), with `limit` in seconds this process was
    going while the child used (next to) no CPU, or in both seconds going and CPU seconds used. Raises TimeoutExpired
    (the child killed) or, with check, CalledProcessError, as subprocess.run does."""
    with subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **popen) as p:
        going, stalled, mark, last = 0.0, 0.0, 0.0, clock()
        while True:
            try:
                out, err = p.communicate(timeout=step)
                break
            except subprocess.TimeoutExpired as e:
                now = clock()
                passed, last = min(now - last, 2 * step), now
                going, stalled = going + passed, stalled + passed
                used = cpu(p.pid)
                if used - mark >= PROGRESS * limit:
                    stalled, mark = 0.0, used
                if stalled >= limit or (going >= limit and used >= limit):
                    p.kill()
                    out, err = p.communicate()
                    raise subprocess.TimeoutExpired(e.cmd, limit, out, err) from None
            except BaseException:
                p.kill()
                raise
    r = subprocess.CompletedProcess(argv, p.returncode, out, err)
    if check:
        r.check_returncode()
    return r
