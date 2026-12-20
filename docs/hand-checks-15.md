# Hand checks on the iPhone 15 Pro

## Renew LiveContainer link moves the expiry (T205)

Not run yet. WebDriverAgent (`com.ryha.wda.xctrunner`) is installed but will not start: `ui-15.sh up` and `reboot` both end with "could not get pid from response" in wda.log, so the phone cannot be driven. Next: find why WDA no longer launches (trust, Developer Mode, profile), then renew with `ifizbox://renew-host` and compare the expiry in Signed Apps before and after.

## Time of Day automation with a passcode set (T206)

Run on the iPhone 15 Pro (iOS 27) with a six-digit passcode on. The target was the standalone Lite app (`ifizbox://`),
because LiveContainer cannot launch (its free-account profile has expired, "Unable to launch ... profile has not been
explicitly trusted"). Automation: "Open URL ifizbox://t206-passcode, every day at 2:30 PM", Run Immediately on, Notify off.
Lite was force-quit first (`ios kill`), the screen locked 10 minutes before.

- At 2:30 the screen woke to Enter Passcode, so the automation fired while locked. Lite was not in the running list.
  The Open URL action did not open the app over the passcode screen.
- After typing the passcode, Lite was in front, running (not before). The URL is handled once the phone is unlocked.
- So with a passcode, "run immediately" does not open an app while locked; it opens at the next unlock. Without a
  passcode (earlier check) it opened apps while locked.

Cleaned up: passcode turned off ("Turn Passcode On" is back), the shortcut deleted. WDA was started before the passcode
and never restarted. Not run: a guest started inside LiveContainer by the automation (the host cannot launch).
