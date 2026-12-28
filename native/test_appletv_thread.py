"""F612b: WebKit kills the app when the page is called off the main thread. Apple TV pairing, signing and installing
report from their own threads and queues, so every event they send goes through emitOnMain."""
import os
import re
import unittest

SOURCES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Sources")


class AppleTVEvents(unittest.TestCase):
    def test_every_event_goes_through_the_main_thread(self):
        for name in ("AppleTV.swift", "AppleTVSign.swift"):
            with open(os.path.join(SOURCES, name), encoding="utf-8") as f:
                source = f.read()
            self.assertIn("emitOnMain(", source)
            self.assertEqual(re.findall(r"\.emit\(.*", source), [], name)


if __name__ == "__main__":
    unittest.main()
