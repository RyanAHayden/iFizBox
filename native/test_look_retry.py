"""B664: a look's token (Sideload.prepared) survives the install that used it, so a retry (This iPhone fails with
pair_again, then Use the Signing Server) still has the IPA. The shell can't run off the phone: the wiring is read
from the source (like test_kept_download.py)."""
import os
import unittest

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Sources", "Sideload.swift")


class LookRetry(unittest.TestCase):
    def setUp(self):
        with open(SRC) as f:
            src = f.read()
        i = src.index("if let tok = c.params[\"token\"] as? String {\n            SignBridge.queue.async {\n                guard let p = prepared")
        self.block = src[i:src.index("guard let url = Apt.httpURL", i)]

    def test_install_by_token_does_not_use_up_the_look(self):
        self.assertNotIn("prepared.removeValue", self.block)
        self.assertIn("guard let p = prepared[tok]", self.block)

    def test_signing_gets_its_own_link_not_the_look_file(self):
        self.assertIn("linkItem(at: p.file", self.block)
        self.assertIn("copyItem(at: p.file", self.block)
        self.assertNotIn("signAndOpen(p.file", self.block)  # signAndOpen deletes its input


if __name__ == "__main__":
    unittest.main()
