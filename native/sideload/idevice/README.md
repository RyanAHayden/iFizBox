# idevice install route ("Install on this iPhone, no server")

The sideload build installs a signed IPA by talking to this phone's own installd through
[idevice](https://github.com/jkcoxson/idevice) (MIT), the way a computer on USB would. No itms-services manifest,
so nothing reaches the Signing Server, there's no install sheet to keep alive, and the app can update itself.

| File | What it does |
| --- | --- |
| `pin.env` | the idevice commit and the cargo features built (`tools/setup/cli/Cargo.toml` pins the same commit) |
| `LICENSE` | idevice's MIT licence, from that commit |
| `patches/*.patch` | our changes on top of that commit (MIT): `pairable_host_set_pin`, a setup code the app picks and shows before the phone connects; `tunnel_set_port_map`, so the tunnel's port can go through a local relay; `0003-say-pairing-refused`, so that when the device rejects pair-verify and the fallback pair-setup also fails, `connect` reports the rejection (PairVerifyFailed) instead of the pair-setup's error (tvOS just closes the socket: "early eof", before asking for a code) |
| `build.sh` | builds `libidevice_ffi.a` + `idevice.h` for arm64 iOS 15 from that commit plus `patches/` on Linux (`--probe`: is the toolchain there) |
| `module.modulemap` | `import IDeviceFFI` for the Swift files |
| `IDevice.swift` | pairing (Keychain), connecting through the built-in VPN (`../vpn/`), AFC upload, installation_proxy with progress |
| `VPNCheck.swift` | the tunnel interfaces that are up, another app's VPN among them, and the probe of 10.7.0.1's ports |
| `KeptRoute.swift` | Install Apps With (`route.keep` / `route.kept`), kept in the Keychain across a reinstall |
| `IDeviceBridge.swift` | the `idevice.*` bridge calls (listed at the top of the file) |
| `test_idevice.py` | the gate's checks that need no phone |

## Routes

- **iOS 17.4+ / iOS 27**: RemotePairing on 10.7.0.1 (port below), an RPPairing tunnel and RSD
  (`tunnel_create_rppairing`, `afc_client_connect_rsd`, `installation_proxy_connect_rsd`). The pairing is made on
  the phone on iOS 27 (Developer Mode > Pair with <app>, a 6-digit code; the app is idevice's pairable host).
  Lockdown's 62078 is refused over loopback on iOS 27.
- **Older iOS**: TCP lockdown on 10.7.0.1:62078 with a pairing record made on a computer (`idevice_pair`,
  jitterbugpair) and imported; a heartbeat runs while connected.

RemotePairing's port isn't fixed: 49152 is the first of iOS's dynamic ports, which remotepairingd usually gets, but
after a restart it can listen elsewhere. A connect probes the port that answered last in this run, then 49152, then
every port `_remotepairing._tcp` is advertised on over mDNS (listed in `NSBonjourServices`), over the route in use
(10.7.0.1). When every port refuses, nothing serves this pairing any more: the
connect fails with `refused` (a turned-down pairing with `pairing_rejected`), and the page pairs again.

Pair-setup isn't allowed over loopback or Wi-Fi (`allowsPairSetup` false), so a connection only ever
verifies an existing pairing. The built-in VPN is on while installing (the app turns it on and off); iOS lets no app switch another app's VPN, so an install turns that VPN off and the person turns it back on afterwards. A build without Network Extensions has no way to connect (`vpn_failed`).

## When the connection drops mid-install

Leaving the app, or a tunnel reset can drop the connection to iOS (idevice's
`Socket(Kind(UnexpectedEof))`, or the watchdog's timeout). That is not iOS refusing the app, so `IDevice.install`
connects again, up to 4 times with a growing pause (`../../sign/HereRecheck.swift` holds the rules), always over the
VPN; a connect
that fails while it is connecting again counts as one of the tries:

- **During the copy**: it carries on from the end of iOS's file in `PublicStaging` (a whole 1 MB chunk back).
- **After the install was sent**: installd goes on without us, so it asks installation_proxy (Browse by bundle ID:
  versions and `Path`) for up to 3 minutes and reports installed when iOS lists the new copy: a new app, a new
  version, or the same version in a new bundle folder. The same version with nothing to tell it from the earlier
  copy counts once it has held for 30 s. Still the earlier copy at the end (one 3-minute deadline per install, however
  often it connects again): it fails and says iOS may still be installing it.

Only installd's own error codes fail an install. A wait that ran far past its 0.5 s tick means iOS suspended the
app; the step's time limit then starts again. The copy's speed in front and in the background goes to the log
(`AFC: copied 351.5 MB in 20.1 s: 18.2 MB/s in front, 17.3 MB/s in the background`, measured on an iPhone 15 Pro).

## Apple TV

The sideload build has bridge calls that install on an Apple TV over Wi-Fi, and the Apple TV page (`web/app/screens/appletv.js`) uses them. Seen working
on an Apple TV 4K (2nd generation, AppleTV11,1) on tvOS 26.5, from an iPhone 15 Pro, with the calls made over Web
Inspector.

- **Pair**: on the TV, open Settings > Remotes and Devices > Remote App and Devices; `appletv.code` takes the
  6-digit code that screen shows. The calls are `appletv.*`, listed at the top of `../../Sources/AppleTV.swift`.
- **Pairing dropped by the TV**: a TV that no longer accepts a pairing makes the calls fail with `pairing_rejected`, and the TV page offers Pair Again. Each install pairs under an identifier of its own (idevice derives the identifier from a name alone, so two installs with the same name would share it).
- **Apps and sign**: `appletv.apps` lists the TV's apps; a tvOS IPA is signed (`appletv.sign`, in
  `../../Sources/AppleTVSign.swift`) with the imported paid certificate and an App Store Connect API key. Signing
  registers the TV in the developer account.
- **Install**: AFC upload, then installation_proxy. The installed app opens.
- **Open**: appletv.launch starts an installed app through CoreDevice's app service (idevice feature `core_device`);
  appletv.apps also reads the TV's tvOS version from lockdown. Neither has been seen working on a real Apple TV yet.
- **Developer Mode on the TV**: not known yet, so it is not stated either way.
- **Free Apple ID route**: not tried on a real Apple TV.
- **Test IPA**: `tvtest/` is a small tvOS test app. `tvtest/build.py OUT.ipa` builds an unsigned IPA on Linux with
  clang and ld64.lld, without the tvOS SDK. `test_tvtest.py` checks it.
- **Page events**: events sent to the page from the pairing, signing and install threads must go through
  `emitOnMain`. WebKit kills the app otherwise.

**Re-signing when iFizBox isn't open**: the free Apple ID route re-signs an Apple TV app only while iFizBox is open.
The signing and the send run in the page's JavaScript, and a tvOS IPA is too much for a background task to count on.
Reasoned from the code and Apple's limits, not measured on a device: the page doesn't run while the app is suspended,
a background app refresh gets about 30 s, and a background processing task runs only when iOS chooses (usually idle
and charging), with no promise before expiry. So the app schedules local notifications ahead instead.
`web/app/core/tvreminders.js` decides when and what: one when an app is due for re-sign (Re-sign Reminder's days
before it expires) and one the day before, never between 20:00 and 10:00, one per TV per day, at most 20. Re-sign
Reminder Off schedules none. `appletv.remind` (`../../Sources/AppleTVReminder.swift`) makes them notifications, and
tapping one opens that Apple TV's page. They are scheduled again at launch and return, after each send, after Forget,
and when the setting changes. Delivery and the tap are not yet checked on a real iPhone.

## Building

`native/build.sh` runs `build.sh` on every build. It needs `rustup target add aarch64-apple-ios`, clang, `IOS_SDK`
and ld64.lld. The source and cargo's `target/` live in `~/.cache/ifizbox/idevice` (or `IFIZBOX_IDEVICE_CACHE`),
shared by all checkouts under a lock. The first build needs the network (git + crates.io, `--locked`).
It uses `ring`, not upstream's default `aws-lc`, which needs cmake and a Mac toolchain to cross-build.
