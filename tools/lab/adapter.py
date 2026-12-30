"""The app's agent-lab adapter (github.com/FIZL0/agent-lab): the real web/app, live in a browser (docs/lab.md).

    agent-lab open --adapter . --chat --tailnet      the lab chat, on this desktop and over the tailnet

- web/app is served as it is, reloaded on an edit. Only index.html gets something added: bridge.js, first in <head>.
- GET /api/* is answered by the site's own server code (worker/node.mjs on a loopback port), so sources, icons and app
  lookups are the real public ones, behind its private-address checks.
- Everything else the site's server has (/sign, /apple, /reviews, /push) answers 404, and the page can connect to
  nothing but the lab (a CSP). Links still open: on an iPhone, a source's Install or Add to Sileo is a real one.
- The phone is fake: tools/concept/sample.py's apt state. /lab-mode/jailbreak, /sideload or /site switches the build.
- Find Sources' list is made here: the local server has no database of collected sources (it answers an empty list).
"""
from __future__ import annotations

import atexit
import gzip
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import date
from pathlib import Path
from urllib.parse import urlencode

from lab.adapter import Adapter, Answer, Request

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "tools/concept"))
import build  # noqa: E402
import sample  # noqa: E402

MODES = ("jailbreak", "sideload", "site")
WATCHED = {".js", ".css", ".html", ".json"}
CSP = "connect-src 'self' data: blob:"


class App(Adapter):
    def __init__(self, root=ROOT, mode="jailbreak"):
        super().__init__()
        self.origin = Path(root)
        self.mode = mode
        self.lock = threading.Lock()
        self.server = None
        self.icons = None
        self.listed = None  # Find Sources' list, once every source answered
        self.point(root)

    # ---- what the lab chat asks
    def point(self, root) -> None:
        self.page_dir = Path(root) / "web/app"

    def chat_root(self) -> Path:
        return self.origin

    def chat_paths(self) -> list[str]:
        return ["web/app"]

    def chat_brief(self) -> str:
        return ("You are the lab chat's agent, in a git worktree of your own: edit the files under web/app/ here (never "
                "the main checkout), and don't commit, queue or merge; the person presses Keep it for that. It is the "
                "real app, in plain HTML, CSS and JS modules with no build step: the page reloads on each edit. "
                "Follow AGENTS.md's look rules (iOS 6 is the base style). "
                f"The page shows the {self.mode} build, on a fake phone (tools/lab/bridge.js).")

    def file_task(self, title, patch, files, branch):
        record = Path(patch).parent / "filed.json"  # each lab branch's tasks: a patch sits on the commits kept before it
        filed = lambda: json.loads(record.read_text()) if record.exists() else {}
        earlier = filed().get(branch, [])
        on_top = f" It is made on top of the change of {', '.join(earlier)}." if earlier else ""
        text = (f"Lab change: {title}. Apply the patch {patch} (made in the lab chat, branch {branch}) with git apply."
                f"{on_top} Check: the web/app tests of the files it changes, and a look at it with tools/smoke/open.mjs")
        # --force: agent-runner takes any two lab tasks for the same work, as they share this wording
        cmd = ["agent-runner", "plan", "add", "F", text, "--files", ",".join(files), "--force"]
        if earlier:
            cmd += ["--after", ",".join(earlier)]
        r = subprocess.run(cmd, cwd=self.origin, capture_output=True, text=True)
        added = re.match(r"added (\w+)", r.stdout)
        if r.returncode == 0 and added:
            with self.lock:
                got = filed()
                got.setdefault(branch, []).append(added[1])
                record.write_text(json.dumps(got))
        return r.returncode == 0, (r.stdout or r.stderr).strip()

    # ---- the page
    @property
    def name(self) -> str:
        return build.domain(self.page_dir).split(".")[0] + " " + self.mode

    def watch(self) -> list[Path]:
        # not all of web/app: the lab reads every watched file about three times a second
        return [p for p in super().watch() if p.suffix in WATCHED and ".test" not in p.name
                and "vendor" not in p.parts and p.stat().st_size < 1_000_000]

    def index(self) -> str:
        lab = {"mode": self.mode, "domain": build.domain(self.page_dir), "apt": sample.apt(),
               "version": (ROOT / "native/VERSION").read_text().strip()}
        head = (f'<meta http-equiv="Content-Security-Policy" content="{CSP}">\n<script>window.__lab = {build.json_safe(lab)};\n'
                + build.script_safe((HERE / "bridge.js").read_text(encoding="utf-8")) + "</script>")
        html = (self.page_dir / "index.html").read_text(encoding="utf-8")
        mark = '<meta charset="utf-8">'
        if mark not in html:
            raise ValueError("index.html changed shape: no place for the bridge")
        return html.replace(mark, mark + "\n" + head, 1)

    def answer(self, request: Request) -> Answer | None:
        path = request.path
        if request.method != "GET":  # read-only: no account, vote or upload, not even in the local server's memory
            return None
        if path == "/api/directory.json":
            return Answer.of_json(self.directory())
        if path.startswith("/api/"):
            return self.api(request)
        if path in ("/", "/index.html"):
            return Answer.of_text(self.index(), type="text/html; charset=utf-8")
        if path.startswith("/lab-mode/"):
            mode = path.rsplit("/", 1)[1]
            if mode not in MODES:
                return Answer.of_text("modes: " + ", ".join(MODES), 404)
            self.mode = mode
            return Answer.of_text('<meta http-equiv="refresh" content="0;url=/">', type="text/html; charset=utf-8")
        if path == "/apple/status":  # the free Apple ID pages show; signing in answers 404
            return Answer.of_json({"on": True})
        if path.startswith("/appicon/"):
            return self.app_icon(path.rsplit("/", 1)[1])
        return None

    def app_icon(self, name: str) -> Answer | None:
        """The shell's appicon/<name>.png (native/build.sh AppIconThumbs)."""
        with self.lock:
            if self.icons is None:
                with tempfile.TemporaryDirectory() as tmp:
                    subprocess.run([sys.executable, str(ROOT / "native/icon/alternates.py"), "thumbs", tmp], check=True,
                                   capture_output=True)
                    self.icons = {p.name: p.read_bytes() for p in Path(tmp).glob("*.png")}
        return Answer(200, "image/png", self.icons[name]) if name in self.icons else None

    # ---- Find Sources
    def directory(self, patience=12) -> list:
        """The app sources lists.json recommends (none modded), read now, in /api/directory.json's shape. One that
        fails or takes over `patience` seconds is left out and tried again next time (the app gives up at 15)."""
        if self.listed is not None:
            return self.listed
        lists = json.loads((self.page_dir / "lists.json").read_text(encoding="utf-8"))
        wanted = [s for s in lists["recommended"]
                  if s.get("kind") == "source" and not s.get("jailbreak") and s.get("tag") != "modded"]
        pool = ThreadPoolExecutor(8)
        asked = [pool.submit(self.listing, s) for s in wanted]
        done = wait(asked, timeout=patience).done
        pool.shutdown(wait=False, cancel_futures=True)
        rows = [f.result() for f in asked if f in done]
        got = [r for r in rows if r]
        if len(got) == len(wanted):
            self.listed = got
        return got

    def listing(self, source: dict) -> dict | None:
        try:
            res = self.api(Request("GET", "/api/fetch", {"url": source["url"]}))
            data = json.loads(res.body) if res.status == 200 else {}
            apps = [{"n": a["name"], "b": a.get("bundleIdentifier") or "",
                     "d": str(a.get("subtitle") or a.get("localizedDescription") or "")[:200], "i": a.get("iconURL") or "",
                     "t": day((a.get("versions") or [a])[0].get("date") or a.get("versionDate"))}
                    for a in data.get("apps", []) if a.get("name")]
        except (OSError, ValueError, AttributeError, TypeError, KeyError):
            return None
        if not apps:
            return None
        upd = max(a["t"] for a in apps)
        # no collector, so no day it was found: the rows say its last update's
        return {"url": source["url"], "name": source["name"], "icon": data.get("iconURL") or apps[0]["i"],
                "first": upd or date.today().isoformat(), "upd": upd, "via": "", "stars": None, "count": len(apps),
                "apps": apps[:60]}

    # ---- the site's server
    def base(self) -> str:
        with self.lock:
            if self.server is None or self.server[0].poll() is not None:
                # PORT=0: node takes a free port itself (one picked here could be taken before node had it)
                env = dict(os.environ, HOST="127.0.0.1", PORT="0", REVIEWS_DB="off", APPLE_RELAY="0")
                proc = subprocess.Popen(["node", str(ROOT / "worker/node.mjs")], env=env, stdout=subprocess.PIPE, text=True)
                atexit.register(proc.kill)
                # node prints where it listens, or exits: no time limit, a loaded machine starts it slowly
                said = re.search(r"http://127\.0\.0\.1:\d+", proc.stdout.readline())
                if not said:
                    proc.kill()
                    proc.wait()
                    proc.stdout.close()
                    raise RuntimeError("worker/node.mjs didn't start")
                threading.Thread(target=drain, args=(proc.stdout,), daemon=True).start()
                self.server = proc, said[0]
            return self.server[1]

    def api(self, request: Request) -> Answer:
        url = self.base() + request.path + "?" + urlencode(request.query, doseq=True)
        req = urllib.request.Request(url, method="GET")
        try:
            res = urllib.request.urlopen(req, timeout=130)
        except urllib.error.HTTPError as e:
            res = e
        except OSError as e:
            return Answer.of_json({"error": f"the lab's server: {e}", "code": "network"}, 502)
        with res:
            body = res.read()
            if res.headers.get("Content-Encoding") == "gzip":  # the Answer carries no such header: hand on plain bytes
                body = gzip.decompress(body)
            if res.status == 200 and self.mode == "jailbreak" and request.query == {"url": "https://repo.chariz.com/", "kind": "packages"}:
                # the fake phone's sample tweaks get their updates (Changes), after a blank line
                body = body.rstrip(b"\n") + b"\n" + sample._extra_packages().encode()
            return Answer(res.status, res.headers.get("Content-Type") or "application/octet-stream", body)


def day(said) -> str:
    """A source's date as YYYY-MM-DD, or "" for any other spelling (the page would say "NaN years ago")."""
    found = re.match(r"\d{4}-\d\d-\d\d", str(said or ""))
    return found[0] if found else ""


def drain(pipe) -> None:
    """Throw away what the site's server says, so a full pipe never stops it."""
    with pipe:
        for _ in pipe:
            pass


ADAPTER = App()
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))  # so atexit stops the site's server when the lab is stopped
