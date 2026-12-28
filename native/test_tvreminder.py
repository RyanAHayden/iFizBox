"""F627: the Apple TV re-sign notifications (Sources/AppleTVReminder.swift), checked as text: UserNotifications only
builds with the iOS SDK. When and what is web/app/core/tvreminders.js (its own test)."""
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def read(*p):
    with open(os.path.join(HERE, *p)) as f:
        return f.read()


class Wiring(unittest.TestCase):
    def test_registered_with_the_apple_tv_calls(self):
        self.assertIn("AppleTVReminder.register(b)", read("Sources", "AppleTV.swift"))
        self.assertIn('b.on("appletv.remind")', read("Sources", "AppleTVReminder.swift"))

    def test_as_many_ids_as_the_page_sends(self):
        js = read("..", "web", "app", "core", "tvreminders.js")
        count = re.search(r"MAX_REMINDERS = (\d+)", js).group(1)
        self.assertIn("(0..<%s)" % count, read("Sources", "AppleTVReminder.swift"))

    def test_the_old_ones_go_first(self):
        swift = read("Sources", "AppleTVReminder.swift")
        add = swift.index(".add(UNNotificationRequest")
        for gone in ("removePendingNotificationRequests", "removeDeliveredNotifications"):
            self.assertLess(swift.index(gone), add)


if __name__ == "__main__":
    unittest.main()
