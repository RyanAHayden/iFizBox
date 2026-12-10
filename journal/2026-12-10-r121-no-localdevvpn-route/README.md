# R121 No-computer install without LocalDevVPN

Research only. 2026-12-10. Phone: iPhone 15 Pro, iOS 27.0.1, a-Shell 2.4.0.

## Desk findings (before any phone time)

- App Store lookup by bundle ID `com.jkcoxson.LocalDevVPN`, country us: 0 results (also by name). Gone.
- (c) `IPA Installer: Dev Utility` (id 6765753853, bundle `yaraven.IPA-installer`, Yaroslav Vorona, v1.3, free with a
  subscription): its own description says it installs through `itms-services` only, for developer, enterprise and ad
  hoc signed IPAs that already carry a valid profile and trusted certificate, "no scripting engines". It gives no
  loopback route and no signing, so it is no route to RemotePairing for a free Apple ID. Not installed or tried.
- What BariStore (barismd, HEAD cloned 2026-12-10) now tells users (`docs/how-it-works.md`, `device/session.py`):
  LocalDevVPN left the App Store; the same job is a proxy app with a rule for `10.7.0.1` that hands packets back:
  **Clash - Rule Based Proxy** (id 6794257189, `com.hako.network`, free, v1.0.20, 2026-12-07) with BariStore's Surge
  module `docs/loopback.sgmodule` (`tun-included-routes = %INSERT% 10.7.0.1/32`, `[IP Rewrite] 10.7.0.1 = reflect`);
  Surge, Loon ($7.99), Shadowrocket ($2.99), Quantumult X have the same `reflect`; sing-box/mihomo apps **Karing**
  (id 6472431552) and **Clash Mi** (id 6744321968), both free, have `loopback-address` (TCP only).
  So route (b) already exists as shipped apps; no reflector in a-Shell is needed, a proxy app's own rule is the
  reflector. Installed proxy apps ship their own Network Extension, so they work with a free profile on our side.
