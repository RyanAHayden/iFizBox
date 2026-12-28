# Tweak load check: why a network tweak can leave an app connected

Current facts, checked 2026-12-28 on an iPhone 15 Pro, iOS 27, with a small signed test app and the public
release of DisconnectAppNetwork.dylib.

## What the tweak hooks

DisconnectAppNetwork.dylib (public source: https://github.com/DevelopCubeLab/DisconnectAppNetwork, release 1.1,
219952 bytes; slices armv7, arm64 and arm64e) links CydiaSubstrate and calls one hooking function,
MSHookMessageEx. It replaces Objective-C methods only:

- NSURLSession dataTaskWithRequest:completionHandler:
- NSURLConnection sendSynchronousRequest, connectionWithRequest:delegate: and start
- WKWebView loadRequest:
- NSURLProtocol canInitWithRequest:
- the AFNetworking and GCDAsyncSocket classes, when they are in the app

It does not touch sockets, the C functions of CFNetwork, or Network.framework. Its own README says WeChat still
connects. The public source is assumed to be the same file the user signed; that copy is not on this machine.

## Why an app can still connect

- An app that does its own networking is not covered. Facebook uses Meta's own stack (Proxygen, with QUIC through
  mvfst, per Meta's 2020 post at https://engineering.fb.com/2020/10/21/networking-traffic/how-facebook-is-bringing-quic-to-billions/).
  The hooks above do not reach it.
- iFizBox injects tweaks into the app's main executable only (native/sign/IPASigner.swift, the check
  `dir == appDir`). App extensions (share, widgets, notification service) get no tweak, so they connect whatever
  the tweak does.
- The sign log reads "Tweaks: <name> (N files)". From the code, N = 4 for this tweak counts the tweak, ElleKit's
  library and the group fix's two files. That is an inference; it is not checked on a device.

## Measured on the phone

Test app: six ways to connect, one per row below. Tweak injected by the website signer's code
(web/app/core/tweaks.js, withElleKit and injectInto) with the public release dylib.

| way to connect | no tweak | with tweak |
| --- | --- | --- |
| NSURLSession request + completion handler | got through | blocked (-1009), returns no task |
| NSURLSession URL + completion handler | got through | got through |
| NSURLSession with delegate | got through | got through |
| NSURLConnection synchronous | got through | blocked (-1009) |
| BSD socket connect | got through | got through |
| Network.framework connection | got through | got through |

So the tweak works only on the Objective-C calls it hooks. The two NSURLSession rows show the same API is blocked
or not depending on which method the app calls.

## When the tweak does not load

- Tweak present, CydiaSubstrate missing (no ElleKit): the app does not open. dyld stops it at launch with
  `Library not loaded: /Library/Frameworks/CydiaSubstrate.framework/CydiaSubstrate`, even though the tweak itself
  loads that library weakly. A missing dependency is a crash, not a silent skip.
  Signing refuses when CydiaSubstrate is missing (tweakProblem in web/app/core/tweaks.js). No other non-system
  library is checked.
- Load command present, tweak file absent: the app opens normally and nothing reports that the tweak is missing.
- Wrong architecture: not tested.

## Showing that a tweak loaded

A small dylib injected after the tweaks can check them. It reads the app's weak @rpath load commands, calls
`dlopen` with RTLD_NOLOAD for each, and shows an alert inside the app: "<name>: loaded", or "<name> did not load."
with dyld's reason. It needs no entitlement and no change in the app. Both results were seen on the phone.

It cannot report the launch-crash case above, because the app never reaches the alert. "Loaded" means the code
is in the process. It does not mean the tweak changes what the app does, so wording must not say "working".
This check is a prototype; it is not in the app yet.

## What a user can do today

This tweak cannot cut Facebook off. iOS's own per-app switch (Settings > Cellular > the app) stops mobile data
for that app, and nothing else.

## Limits

- The user's file was not examined; the public release was used.
- Facebook's and WhatsApp's binaries were not inspected, and Facebook was not run with the tweak.
- Extensions were not measured; the statement is from the code.
- The check was run only in a test app, not in a third-party app.
