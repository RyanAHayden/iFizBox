"""subprocess.run for tests with slow children, whose time limit doesn't count the time the tests were stopped.

Pausing agent-runner stops (SIGSTOP) a running gate's whole process group and continues it later, but
subprocess.run's timeout is wall-clock time and goes on: a pause of a few minutes ran the Swift signer past its
600 s limit the moment the gate went on (T269). run() waits in one-second steps and counts each as two seconds at
most, so a stop of any length costs the limit next to nothing, while a child that hangs still hits it. Stdlib only.
"""
import subprocess
import time


def run(argv, limit: float, *, check: bool = False, step: float = 1.0, clock=time.monotonic,
        **popen) -> subprocess.CompletedProcess:
    """subprocess.run(argv, capture_output=True, timeout=limit, **popen), with `limit` in seconds this process was
    going. Raises TimeoutExpired (the child killed) or, with check, CalledProcessError, as subprocess.run does."""
    with subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **popen) as p:
        used, last = 0.0, clock()
        while True:
            try:
                out, err = p.communicate(timeout=step)
                break
            except subprocess.TimeoutExpired as e:
                now = clock()
                used, last = used + min(now - last, 2 * step), now
                if used >= limit:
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
