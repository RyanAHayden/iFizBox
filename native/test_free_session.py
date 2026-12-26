"""F614: the free Apple ID's sign-in kept in the Keychain (FreeSession.swift), this device only, sideload build only."""
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))


def read(name):
    with open(os.path.join(HERE, "Sources", name), encoding="utf-8") as f:
        return f.read()


class FreeSession(unittest.TestCase):
    def test_keychain_this_device_only(self):
        src = read("FreeSession.swift")
        self.assertIn("kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly", src)
        self.assertIn("OwnKeychain.scoped", src)
        self.assertNotIn("UserDefaults", src)

    def test_sideload_only(self):
        src = read("FreeSession.swift")
        # every call goes through SignBridge.run, which refuses the jailbreak build
        self.assertEqual(src.count('b.on("freeid.'), 3)
        self.assertEqual(src.count("SignBridge.run(c)"), 3)

    def test_registered_and_dropped_with_the_certificate(self):
        src = read("SignBridge.swift")
        self.assertIn("FreeSession.register(b)", src)
        self.assertIn("SignStore.removeIdentity(); FreeSession.drop()", src)


if __name__ == "__main__":
    unittest.main()
