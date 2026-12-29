#!/usr/bin/env python3
"""tools/lab/adapter.py without agent-lab installed: a stand-in for its lab.adapter module."""
import importlib.util, shutil, sys, types, unittest
from dataclasses import dataclass, field
from pathlib import Path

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


class Adapter:
    def watch(self):
        return sorted(p for p in Path(self.page_dir).rglob("*") if p.is_file())


def load():
    mod = types.ModuleType("lab.adapter")
    mod.Adapter, mod.Answer, mod.Request = Adapter, Answer, Request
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

    def test_modes(self):
        self.assertIn('"mode":"jailbreak"', self.get("/").body.decode())
        self.get("/lab-mode/site")
        self.assertIn('"mode":"site"', self.get("/").body.decode())
        self.assertEqual(self.get("/lab-mode/nope").status, 404)

    def test_nothing_that_acts_is_answered(self):
        for path in ("/api/account", "/sign/upload", "/reviews/x", "/apple/auth", "/push/subscribe"):
            self.assertIsNone(self.app.answer(Request("POST", path)), path)

    def test_watches_an_edited_file_but_no_tests(self):
        names = {p.name for p in self.app.watch()}
        self.assertTrue({"app.js", "ios6.css", "index.html"} <= names)
        self.assertFalse([n for n in names if ".test." in n])

    @unittest.skipUnless(shutil.which("node"), "node isn't installed")
    def test_api_is_the_sites_server_and_refuses_private_hosts(self):
        a = self.get("/api/fetch", url="http://127.0.0.1:1/x")
        self.assertIn(a.status, (400, 403), a.body)
        self.assertIn(b"error", a.body)


if __name__ == "__main__":
    unittest.main()
