"""tools/setup/release.sh publishes as the repo's owner, whichever gh account is active (B808).

The toolchains and gh are stubs: rustup lists no targets, so every build is skipped and --allow-missing publishes."""

import os
import subprocess
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "setup", "release.sh")

GH = """#!/bin/sh
if [ "$1 $2" = "auth token" ]; then
  [ "$4" = owner ] || exit 1
  echo owner-token
  exit 0
fi
echo "${GH_TOKEN:-none} $1 $2" >> "$GH_LOG"
"""


class SetupReleasePublishAccount(unittest.TestCase):
    def publish(self, **extra):
        with tempfile.TemporaryDirectory() as d:
            stubs, root, log = os.path.join(d, "bin"), os.path.join(d, "root"), os.path.join(d, "gh.log")
            os.makedirs(stubs)
            os.makedirs(os.path.join(root, "web", "app"))
            subprocess.run(["git", "init", "-q", root], check=True)
            for name, body in (("gh", GH), ("rustup", "#!/bin/sh\n"), ("cargo", "#!/bin/sh\nexit 1\n")):
                path = os.path.join(stubs, name)
                with open(path, "w") as f:
                    f.write(body)
                os.chmod(path, 0o755)
            env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_TOKEN")}
            env.update(PATH=stubs + os.pathsep + env["PATH"], GH_LOG=log, IFIZBOX_STRAY_ROOT=root,
                       IFIZBOX_RELEASE_REPO="owner/name", **extra)
            r = subprocess.run([SCRIPT, "--allow-missing", "--out", os.path.join(d, "out")], env=env,
                               capture_output=True, text=True, timeout=60)
            self.assertEqual(r.returncode, 0, r.stderr)
            with open(log) as f:
                return f.read().splitlines()

    def test_uploads_with_the_owners_token(self):
        calls = self.publish()
        self.assertIn("owner-token release upload", calls)
        self.assertTrue(all(c.startswith("owner-token ") for c in calls), calls)

    def test_a_token_in_the_environment_wins(self):
        calls = self.publish(GH_TOKEN="given-token")
        self.assertIn("given-token release upload", calls)


if __name__ == "__main__":
    unittest.main()
