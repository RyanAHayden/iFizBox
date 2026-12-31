# The "NEVPNErrorDomain error 2" alert in Shortcuts

Shortcuts can show "The operation couldn't be completed. (NEVPNErrorDomain error 2.)" with Show and OK, over All Shortcuts. The alert is Shortcuts' own. iFizBox cannot dismiss it.

## What raises it

The Set VPN action (`is.workflow.actions.vpn.set`, set to Connect) raises it when it fails.

Of the Shortcuts iFizBox ships, only the Restore My VPN Shortcut has a Set VPN action. It is in the switch-back branch, which runs when the Shortcut gets `{"back":1}`. Cellular Installs has no VPN action and does not raise this alert.

Measured on an iPhone 15 Pro, iOS 27, Wi-Fi only, with Tailscale as the other VPN and the iFizBox VPN selected before each switch-back: all 5 switch-back runs that the phone log captured ended with the error (`WFSetVPNAction ... finished with error {domain: NEVPNErrorDomain, code: 2}`, then "Shortcut failed" at WFActionIndex 19). Tailscale was connected after the run that was checked in Settings, so the error does not mean the switch failed.

## When the alert stays on screen

The way a run is started decides what the user sees.

- Run with a return link (an x-callback-url with x-error, which is how the app always starts Restore My VPN): Shortcuts opens `ifizbox://restore-vpn?...&r=error&errorCode=2` and shows no alert.
- Run without a return link (`shortcuts://run-shortcut?...`): the alert stays over All Shortcuts. Left unanswered, it is seen again as Shortcuts opens for the next run, and vanishes as that run starts. The run itself goes on as usual.
- Tapping Show opens the Shortcut that failed. For this alert it opens Restore My VPN with the error on its Connect to own VPN action.

## What iFizBox does about it

Nothing. iFizBox's own runs carry a return link, so they leave no alert. A plain run of Restore My VPN with no input sets no VPN. No way to stop Set VPN from raising error 2 is known. Catching the error inside the Shortcut has not been tried.

## How it was measured

Restore My VPN was run from URLs with the screen recorded and `pymobiledevice3 syslog live -e NEVPNError` running: first `{"store":1}` with Tailscale up, then `{"back":1}` with and without a return link, each followed by opening Shortcuts or a Cellular Installs `{"check":1}` run. A run with a return link left no alert for the next run or for a plain opening of Shortcuts.

## Not verified

- Which earlier run left an alert that is already on screen. A screen recording does not show it, only Show on the phone does. A hand-made or third-party Shortcut with a Set VPN action, or a run started without a return link, would do it; neither is shown to have happened.
- Leaving Shortcuts during a switch-back: only pressing Home at once was tried, one time. No alert was left.
- A `{"run":1}` run on cellular data: the test iPhone has no SIM.
- Other iOS versions.
