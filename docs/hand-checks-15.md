# Hand checks on the iPhone 15 Pro

## Renew LiveContainer link moves the expiry (T205)

Not run yet. WebDriverAgent (`com.ryha.wda.xctrunner`) is installed but will not start: `ui-15.sh up` and `reboot` both end with "could not get pid from response" in wda.log, so the phone cannot be driven. Next: find why WDA no longer launches (trust, Developer Mode, profile), then renew with `ifizbox://renew-host` and compare the expiry in Signed Apps before and after.

## Custom Install with the pairing broken, then Use the Signing Server (T204)

Not finished. WebDriverAgent starts again. Custom Install of a small test app (look through a Tailscale-served link, pairing broken by Unpair This Device in Developer Mode) stops at "Sign In Needed": this copy has no free Apple ID signed in, and that check comes before any This iPhone failure, so no Use the Signing Server offer appears. What the look kept did hold: the log says "Using the IPA downloaded for the look-first sheet". Next: sign the spare free Apple ID in (Use a Free Apple ID > Set Up, 2FA code alert), or use a paid certificate, then repeat; re-pair with Pair with iFizBox in Developer Mode afterwards.
