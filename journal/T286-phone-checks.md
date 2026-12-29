# T286a: four Lite checks on the iPhone 15 Pro

Result: all four checks passed. No bug filed for them.

## Build and device

- Device: iPhone 15 Pro, iOS 27.0.1, driven through tools/ui-15.sh.
- Build: main at 2fa00a2 (1.7.0, 8050), sideload IPA built with `native/build.sh ipa` and installed. The Settings footer reads "Version 1.7.0 (8050) · 2fa00a2" (t286a-settings.png).
- The paid signing identity was not touched; Installed shows iFizBox with 325 days left.

## Checks

### B745: Return to Home After

- Setting Never, Installed on screen. The app was backgrounded 19:47:38 to 19:58:53 (11 min 15 s). Same app process (pid unchanged since 19:30). The list stayed, with no "Could not read or save" message (t286a-stay-before.png, t286a-stay-after.png).
- An earlier run at the 2 Minutes setting, with other apps (camera, Safari) opened, landed on Home and refreshed the sources, as the setting should. Installed then drew its full list with no message (t286a-installed-before.png). That run lasted only about 10 minutes, so it was repeated.
- Setting restored to 2 Minutes.

### F624b: Filter panel > Platform > tvOS

- Browse > Top 25 lists only Streamer tvOS (t286a-top-tvos.png).
- Search "stream" lists only Streamer tvOS from added sources; Streamer iOS is filtered out (t286a-search-tvos.png).
- Browse > New is empty with "No packages match your filters". That is correct: New reaches back 30 days and Streamer 1.3.0 is dated 2025-05-22 (t286a-new-tvos.png).
- Search rows show no tvOS pill, on purpose (B529). Search's "Other Sources" tweaks are not affected by Platform; they follow Show Incompatible only.
- Filters cleared afterwards.

### F628: tvOS app from a source

- Added https://raw.githubusercontent.com/StreamerApp/Streamer/main/altstore.json.
- Streamer tvOS has the tvOS badge on its Details page (t286a-streamer-tvos-page.png). A source page's own app rows never draw badges.
- Streamer tvOS is listed in Browse > tvOS (t286a-browse-tvos.png).
- Source removed afterwards.

### B777: tvOS IPA added by URL

- Added https://github.com/StreamerApp/Streamer/releases/download/1.3.0/Streamer-tvOS.ipa with Download from URL.
- Install IPAs shows its real icon with a tvOS badge, no question mark (t286a-ipa-added.png).
- Deleted afterwards.

## Hiccups

- B778 held the iPhone at first. WebDriverAgent did not answer until the leftover runner process was killed (`ios kill`).

## Noticed, not investigated

- The phone's crash list has many iFizBoxWidget reports from today and earlier days. The newest (19:22 today, EXC_BREAKPOINT about 60 ms after launch) is from build 8032, not the tested 8050. No newer report was listed at about 19:45.

## Not verified

- A positive tvOS match in Browse > New (no recent tvOS build).
- B745's original failure cannot be forced; this is one passive run of 11 minutes.
- signing.status was not queried (nothing signing-related changed).
- Whether the current build's widget still crashes. A follow-up plan task covers it.
