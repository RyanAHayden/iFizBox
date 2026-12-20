# Hand checks on the iPhone 15 Pro

## Renew LiveContainer link moves the expiry (T205)

Not run yet. WebDriverAgent (`com.ryha.wda.xctrunner`) is installed but will not start: `ui-15.sh up` and `reboot` both end with "could not get pid from response" in wda.log, so the phone cannot be driven. Next: find why WDA no longer launches (trust, Developer Mode, profile), then renew with `ifizbox://renew-host` and compare the expiry in Signed Apps before and after.
