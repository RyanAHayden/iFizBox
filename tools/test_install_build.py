"""tools/install-build.sh: the release route installs the latest release's asset through the device's own script
under its lock, prints the installed version, and refuses a busy device. Fake gh and fake device scripts: never the
real phones, simulator or GitHub."""
import os
import plistlib
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "install-build.sh"


class InstallBuild(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.bin = self.dir / "bin"
        self.bin.mkdir()
        self.work = self.dir / "work"
        self.log = self.dir / "calls"
        ipa = self.dir / "iFizBox.ipa"
        with zipfile.ZipFile(ipa, "w") as z:
            z.writestr("Payload/iFizBox.app/Info.plist", plistlib.dumps(
                {"CFBundleShortVersionString": "9.8.7", "CFBundleVersion": "123"}))
        # gh release download --pattern P --dir D ...: copies the fixture to D/P
        self.fake("gh", f'''d=; p=
while [ $# -gt 0 ]; do case $1 in --dir) d=$2;; --pattern) p=$2;; esac; shift; done
cp "{ipa}" "$d/$p"''')
        self.ui = self.dir / "ui.sh"
        self.ui.write_text(f'''echo "$@" >> "{self.log}"
case $1 in state) echo "T9"; exit 75;; lock) [ -z "$BUSY" ] || exit 1;; esac
exit 0''')
        self.env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "IFIZBOX_INSTALL_DIR": str(self.work),
                    "IFIZBOX_UI_15": str(self.ui), "IFIZBOX_UI_TIDY": "0"}

    def tearDown(self):
        self.tmp.cleanup()

    def fake(self, name, body):
        p = self.bin / name
        p.write_text("#!/bin/sh\n" + body + "\n")
        p.chmod(0o755)

    def run_script(self, *args, **env):
        return subprocess.run(["sh", str(SCRIPT), *args], env={**self.env, **env}, capture_output=True, text=True,
                              timeout=60)

    def test_release_installs_under_the_lock_and_prints_the_version(self):
        r = self.run_script("15", "release")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), "installed iFizBox 9.8.7 (123) on 15 (release)")
        calls = self.log.read_text().splitlines()
        self.assertEqual(calls[0], "lock USER")
        self.assertTrue(calls[1].startswith("USER install ") and calls[1].endswith("release-iFizBox.ipa"), calls)
        self.assertEqual(calls[-1], "unlock USER")

    def test_a_busy_device_exits_75_and_installs_nothing(self):
        r = self.run_script("15", "release", BUSY="1")
        self.assertEqual(r.returncode, 75, r.stderr)
        self.assertIn("in use", r.stderr)
        self.assertNotIn("install", self.log.read_text())

    def test_bad_arguments_print_usage(self):
        for args in (["15"], ["tv", "release"], ["15", "nightly"], ["15", "ensure"], ["7", "installed"]):
            self.assertEqual(self.run_script(*args).returncode, 2, args)

    def test_background_runs_it_and_notifies(self):
        note = self.dir / "note"
        self.fake("notify-fake", f'echo "$@" > "{note}"')
        r = self.run_script("--bg", "15", "release", IFIZBOX_NOTIFY=str(self.bin / "notify-fake"))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("in the background", r.stdout)
        import time
        for _ in range(100):
            if note.exists() and note.read_text().strip():
                break
            time.sleep(0.1)
        self.assertIn("installed iFizBox 9.8.7 (123) on 15", note.read_text())


if __name__ == "__main__":
    unittest.main()
