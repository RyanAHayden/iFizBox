# tvOS apps Lite can suggest (R159, checked 2026-12-28)

## Answer

- Unsigned tvOS IPAs from their own projects exist: RetroArch, Provenance, Yattee, Streamyfin, Manic EMU, MAME4tvOS,
  Stremio and two add-on media players (Nuvio TV, Orivio TV).
- No source found publishes them with a `platform` field. Lite learns that a build is tvOS's from a `platform` field or
  from the IPA itself, and reads the IPA only when its app page is opened. So a tvOS build does not show under Apps for
  Apple TV just because its source is added. iFizBox needs a source of its own with `"platform": "tvos"`.
- No tvOS IPA: UTM (241 IPA assets in 40 releases, none tvOS), iCube, iFly, PPSSPP, Delta, Moonlight. Kodi publishes
  tvOS `.deb` files only, at <https://mirrors.kodi.tv/releases/darwin/tvos/>, no IPA.

## Checked builds

`DTPlatformName` was read from each IPA's own `Info.plist` with HTTP Range requests, so each link served the file that
day. All read `appletvos`.

| App | Publisher | Version, date | Min tvOS | Size | Licence | Link |
|---|---|---|---|---|---|---|
| RetroArch | libretro (official) | 1.22.2, 2025-11-20 | 11.0 | 417 MB | GPL-3.0 | <https://buildbot.libretro.com/stable/1.22.2/apple/tvos-arm64/RetroArchTV.ipa> |
| Provenance | Provenance-Emu (official) | 3.3.0, 2026-03-14 | 17.6 | 782 MB | BSD-style, name and logo not for commercial use | <https://github.com/Provenance-Emu/Provenance/releases/download/3.3.0/Provenance-3.3.0-tvOS.ipa> |
| Provenance Alpha | Provenance-Emu (official) | 3.4.0 (11843), 2026-12-28 | 17.6 | 757 MB | same | <https://github.com/Provenance-Emu/Provenance/releases/download/alpha/Provenance-tvOS.ipa> |
| Yattee | yattee (official) | 2.0.0 beta 278, 2026-10-31 | 18.0 | 30 MB | AGPL-3.0 | <https://github.com/yattee/yattee/releases/download/2.0.0-beta.278/Yattee-2.0.0-tvOS.ipa> |
| Streamyfin (Jellyfin client) | streamyfin (official) | 0.55.2, 2026-10-09 | 16.4 | 59 MB | MPL-2.0 | <https://github.com/streamyfin/streamyfin/releases/download/v0.55.2/streamyfin-ios-tv.ipa> |
| Manic EMU ("SideloadJIT") | Manic-EMU (official) | 2.1.0, 2026-12-16 | 15.0 | 243 MB | AGPL-3.0; free with paid Premium | <https://github.com/Manic-EMU/ManicEMU/releases/download/v2.1.0/ManicEMUTV.v2.1.0.SideloadJIT.ipa> |
| MAME4tvOS | yoshisuga (official) | 2022.5, 2022-12-12 | 13.4 | 46 MB | GPL-2.0 | <https://github.com/yoshisuga/MAME4iOS/releases/download/2022.5/MAME4tvOS-2022.5-139.ipa> |
| Stremio | Stremio (official) | 2.1.4 (29), 2026-12-09 | 15.0 | 78 MB | closed source, free | <https://dl.strem.io/apple/2.1.4b29/tvos/stremio_tvOS.ipa> |
| Nuvio TV | bobsupra | 3.6.1, 2026-12-25 | 18.0 | 129 MB | GPL-3.0 | <https://github.com/bobsupra/NuvioTVOS/releases/download/tvos-beta-3.6.1/NuvioTV-3.6.1-unsigned-release.ipa> |
| NuvioTV (another port) | youngchris29-art | 0.3.0 beta 31, 2026-12-25 | 26.0 | 45 MB | GPL-3.0 | <https://github.com/youngchris29-art/NuvioTV/releases/download/tvos-v0.3.0-beta.31/NuvioTV.ipa> |
| Orivio TV | prehakanson-art | 0.18, 2026-12-06 | 17.0 | 53 MB | GPL-3.0 | <https://github.com/prehakanson-art/OrivioTVAppleTV/releases/download/v0.18/OrivioTV-V0.18.Sideload.ipa> |

## Sources and their platform field

| Source | tvOS entries | `platform` field |
|---|---|---|
| The 21 AltStore-format sources in the app's code | MAME4tvOS 2022.3 only (SideStore Team Picks, Quantum Source) | no tvOS value (Provenance's has `iOS` values, on other apps) |
| <https://buildbot.libretro.com/stable/altstore.json> | none (iPhone RetroArch only) | no |
| <https://dl.strem.io/apple/altstore/source.json> | none (an AltStore PAL manifest, not an IPA) | no |
| <https://raw.githubusercontent.com/bobsupra/NuvioTVOS/main/apps.json> | Nuvio TV | no |
| <https://raw.githubusercontent.com/panhead2016/PanApps/HEAD/tvos-apps.json> (third party) | Stremio, NuvioTV, Nuvio TV, Orivio TV, Provenance | no |

## Left out

- Popcorn Time (a torrent player for pirated films).
- Patched Infuse Pro builds (cracked paid app), MuTube (patched YouTube).
- Third-party repacks: Kodi 19.5 (sojubada), Lume builds (hmillst; the app is free on the App Store).
- Swiftfin v70 (January 2022; the current app is on the App Store).
- tvOS Browser (no licence, third-party build, tvOS 26.4).

## Not checked

- No build was signed or installed on an Apple TV.
- RetroArch's nightly IPA answers a Range request with the whole file, so its platform was not read; the stable one
  was.
- Whether Manic EMU's "SideloadJIT" build runs all its cores without JIT.
- The GitHub search was by name, topic and code search; a project that names its tvOS asset without "tv" could be
  missed.

## Recommendation

A source of iFizBox's own for Apple TV, separate from `/repo/source.json`: other AltStore clients ignore `platform`
and would offer a tvOS build to an iPhone, and `/repo/source.json` is rebuilt with one app at each release
(`tools/altsource.py`) and served from the latest release. Start with the open-source official builds: RetroArch,
Provenance, Yattee, Streamyfin, Manic EMU. A script refreshes it from the projects' releases. It links to their files
and hosts none.
