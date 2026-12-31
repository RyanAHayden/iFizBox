#!/usr/bin/env python3
"""tools/lab/adapter.py without agent-lab installed: a stand-in for its lab.adapter module."""
import gzip, importlib.util, itertools, shutil, subprocess, sys, tempfile, types, unittest
from dataclasses import dataclass, field
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]


@dataclass
class Request:
    method: str
    path: str
    query: dict = field(default_factory=dict)
    body: bytes = b""


@dataclass
class Answer:
    status: int = 200
    type: str = "application/json"
    body: bytes = b""

    @classmethod
    def of_json(cls, data, status=200):
        import json
        return cls(status, "application/json", json.dumps(data).encode())

    @classmethod
    def of_text(cls, text, status=200, type="text/plain"):
        return cls(status, type, text.encode())


@dataclass
class Option:
    name: str
    choices: list
    label: str = ""


class Adapter:
    picked = property(lambda self: {o.name: o.choices[0] for o in self.options} | getattr(self, "_picked", {}))

    def pick(self, values):
        self._picked = values

    def watch(self):
        return sorted(p for p in Path(self.page_dir).rglob("*") if p.is_file())


def load():
    mod = types.ModuleType("lab.adapter")
    mod.Adapter, mod.Answer, mod.Option, mod.Request = Adapter, Answer, Option, Request
    sys.modules["lab"], sys.modules["lab.adapter"] = types.ModuleType("lab"), mod
    spec = importlib.util.spec_from_file_location("app_lab_adapter", ROOT / "tools/lab/adapter.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class Lab(unittest.TestCase):
    def setUp(self):
        self.app = load().App()
        self.addCleanup(lambda: self.app.server and (self.app.server[0].kill(), self.app.server[0].wait()))

    def get(self, path, **query):
        return self.app.answer(Request("GET", path, query))

    def test_index_is_the_real_page_with_the_bridge_first(self):
        html = self.get("/").body.decode()
        self.assertLess(html.index("ifizboxNative"), html.index('src="theme-boot.js"'))
        self.assertIn("connect-src 'self'", html)
        self.assertIn('src="app.js"', html)

    def test_the_build_switch(self):
        name = self.app.name
        self.assertIn('"mode":"jailbreak"', self.get("/").body.decode())
        for said, mode in (("Lite", "sideload"), ("Web", "site"), ("Jailbreak", "jailbreak")):
            self.app.pick({"build": said})
            self.assertIn(f'"mode":"{mode}"', self.get("/").body.decode())
            self.assertEqual(self.app.name, name)  # the browser keeps the pick under the lab's name

    def test_nothing_that_acts_is_answered(self):
        for path in ("/api/account", "/sign/upload", "/reviews/x", "/apple/auth", "/push/subscribe"):
            self.assertIsNone(self.app.answer(Request("POST", path)), path)

    def test_watches_an_edited_file_but_no_tests(self):
        names = {p.name for p in self.app.watch()}
        self.assertTrue({"app.js", "ios6.css", "index.html"} <= names)
        self.assertFalse([n for n in names if ".test." in n])

    def test_a_second_keep_files_its_own_task_after_the_first(self):
        filed = []

        def plan_add(cmd, **kw):  # agent-runner plan add: two lab texts read as the same work to it
            if filed and "--force" not in cmd:
                return subprocess.CompletedProcess(cmd, 3, "", "not added: already open, and may be the same work")
            filed.append(cmd)
            return subprocess.CompletedProcess(cmd, 0, f"added F90{len(filed)}\n", "")

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(subprocess, "run", plan_add):
            def keep(n, branch):
                return self.app.file_task(f"change {n}", Path(tmp) / f"keep-{n}.patch", ["web/app/app.js"], branch)

            for n, branch in ((1, "lab/a"), (2, "lab/a"), (3, "lab/b")):
                ok, said = keep(n, branch)
                self.assertTrue(ok, said)
            self.app = load().App()  # the lab restarted: the chat's branch is still there
            self.assertTrue(keep(4, "lab/a")[0])
        after = [c[c.index("--after") + 1] if "--after" in c else "" for c in filed]
        self.assertEqual(after, ["", "F901", "", "F901,F902"])

    def test_a_gzipped_index_is_handed_on_plain(self):
        res = mock.MagicMock(status=200, headers={"Content-Type": "text/plain", "Content-Encoding": "gzip"})
        res.read.return_value = gzip.compress(b"Package: a\n")
        with mock.patch.object(self.app, "base", lambda: "http://127.0.0.1:1"), mock.patch("urllib.request.urlopen", lambda *a, **k: res):
            self.assertEqual(self.get("/api/fetch", url="https://repo.example/", kind="packages").body, b"Package: a\n")
            res.read.return_value = gzip.compress(b"Package: a")  # no newline at the end, as Chariz's
            chariz = self.get("/api/fetch", url="https://repo.chariz.com/", kind="packages").body
            self.assertTrue(chariz.startswith(b"Package: a\n\nPackage: "), chariz[:40])

    def test_find_sources_lists_the_recommended_app_sources(self):
        import json
        lists = {"recommended": [
            {"kind": "source", "name": "Good", "tag": "dev", "url": "https://good.example/apps.json"},
            {"kind": "source", "name": "Down", "tag": "dev", "url": "https://down.example/apps.json"},
            {"kind": "source", "name": "Tweaks", "url": "https://tweaks.example/", "jailbreak": True},
            {"kind": "source", "name": "Mod", "tag": "modded", "url": "https://mod.example/apps.json"}]}
        source = {"apps": [{"name": "App", "bundleIdentifier": "a.b", "subtitle": "does", "iconURL": "https://good.example/i.png",
                            "versions": [{"date": "2026-05-04T10:00:00Z"}]}]}
        asked = []

        def api(request):
            asked.append(request.query.get("url"))
            if request.query.get("url") == "https://good.example/apps.json":
                return Answer.of_json(source)
            return Answer.of_json({"error": "no"}, 502)

        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(self.app, "api", api):
            (Path(tmp) / "lists.json").write_text(json.dumps(lists))
            self.app.page_dir = Path(tmp)
            got = json.loads(self.get("/api/directory.json").body)
        self.assertEqual(sorted(asked), ["https://down.example/apps.json", "https://good.example/apps.json"])
        self.assertEqual([(s["name"], s["url"], s["count"], s["upd"]) for s in got],
                         [("Good", "https://good.example/apps.json", 1, "2026-05-04")])
        self.assertEqual(got[0]["first"], "2026-05-04")  # the row's "found …" has a day to say
        self.assertEqual(got[0]["apps"], [{"n": "App", "b": "a.b", "d": "does", "i": "https://good.example/i.png", "t": "2026-05-04"}])
        self.assertEqual(load().day("04/05/2026"), "")  # another spelling would read "found NaN years ago"

    @unittest.skipUnless(shutil.which("node"), "node isn't installed")
    def test_api_is_the_sites_server_and_refuses_private_hosts(self):
        a = self.get("/api/fetch", url="http://127.0.0.1:1/x")
        self.assertIn(a.status, (400, 403), a.body)
        self.assertIn(b"error", a.body)

    @unittest.skipUnless(shutil.which("node"), "node isn't installed")
    def test_a_slow_start_of_the_sites_server_is_waited_for(self):
        clock = itertools.count(0, 1000)  # as on a loaded machine: ages pass while node starts
        with mock.patch("time.time", lambda: next(clock)):
            url = self.app.base()
        self.assertRegex(url, r"^http://127\.0\.0\.1:[1-9]\d*$")


if __name__ == "__main__":
    unittest.main()
