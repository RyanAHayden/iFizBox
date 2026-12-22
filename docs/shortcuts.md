# Shortcuts, Siri, Spotlight, widget and controls

iFizBox's app brings its own actions (`native/intents/README.md`): nothing to build by hand. They show in the
Shortcuts app under iFizBox, in Spotlight, and for Siri. The sideload app has the first three; the jailbreak app all.

| action | sideload app | jailbreak app |
|---|---|---|
| Check for Updates | apps you installed with iFizBox | apt packages (refreshes sources first) |
| Add Source (URL) | yes | yes |
| Restore My Packages (file) | adds the file's sources | sources, packages and Ignored Upgrades |
| Install All Updates | – | yes |
| Respring | – | yes, also a Control Center control |
| Userspace Reboot | – | yes, also a Control Center control |
| Export My Packages | – | yes |

Check for Updates returns one line per update (`Name 1.0 → 1.1`); use **Count** for the number. Install All Updates
returns the packages it installed.

## Recipes

- **Daily update notice.** Automation → Time of Day → Run Immediately. Actions: Check for Updates; Count (Items);
  If Count is greater than 0: Show Notification "iFizBox: (Count) updates".
- **Update everything at night (jailbreak).** Automation → Time of Day, 03:00, When Charging → Run Immediately.
  Install All Updates; then Respring if the dialog asked for it (or leave that to Settings > Updates > After a Respring Update).
- **Action button.** Settings → Action Button → Controls (Respring, Userspace Reboot) or Shortcut (any action above).
- **Add a repo from a link.** Share sheet shortcut (accepts URLs): Add Source with Shortcut Input. iFizBox opens its Add
  Source alert filled in; you still tap Add Source. (iFizBox is also in the share sheet itself: `native/share/README.md`.)
- **Open YouTube links in a re-signed YouTube (sideload app).** A re-signed app loses its site's universal links, so
  youtube.com links open in Safari. YouTube's page in iFizBox (while it's installed) has Open YouTube Links in This App:
  it adds the Open in YouTube Shortcut (`tools/shortcuts/open-in-youtube.plist`). Share a youtube.com, m.youtube.com,
  youtu.be or Shorts link to it and it opens as `youtube://www.youtube.com/watch?v=…`. More apps go in the table in
  `web/app/core/linkshortcuts.js`.
- **Back up before a re-jailbreak.** Export My Packages; Save File to iCloud Drive. After the re-jailbreak (or on a new
  phone): Get File; Restore My Packages. Packages no source has any more are listed, not installed.
- **Renew LiveContainer every 5 days (sideload app inside LiveContainer).** Automation → Time of Day, every 5 days → Run Immediately.
  A free profile lasts 7 days, so the renewal lands before it ends. The renewal needs LiveContainer listed under Settings > Installation & Signing > Signed Apps with the bundle ID it is installed under; otherwise iFizBox shows "LiveContainer isn't one of the apps signed here, so nothing was renewed."
  Action: Open URLs `livecontainer://livecontainer-launch?bundle-name=com.ryha.ifizbox.app&open-url=aWZpemJveDovL3JlbmV3LWhvc3Q=` (the base64 form of `ifizbox://renew-host`: LiveContainer does not deliver the percent-encoded one to the guest). The old `ifizbox://renew` link still works the same.
  iFizBox, running as a guest, re-signs and reinstalls LiveContainer, with no alert. It gets a fresh profile only while the Free Apple ID is signed in in the app; with no sign-in the expiry stays, and the next launch says it wasn't renewed. It keeps LiveContainer's keychain groups, so iFizBox keeps its certificate and pairing. The install call
  never returns (installd ends LiveContainer), so iFizBox waits and checks the app list again. It needs This iPhone paired
  and set up (Installation & Signing); otherwise it shows a short notice and does nothing.
  On the next launch iFizBox checks the host's new expiry and shows "LiveContainer renewed: expires <date>." (or says it wasn't renewed).
  A phone with a passcode that is locked when the time comes runs the automation at the next unlock, since Shortcuts can't open apps on a locked phone.
  Making the automation on iOS 27: the Automation page's + opens a "New Shortcut" generator, not the old trigger list. Describe it there ("every day at 8:20 PM, open URL …"), then tap Edit: the top card reads At 8:20 PM; its arrow shows Event Time of Day, Repeat, Automation (on = Run Immediately, no ask) and Notify. Tested on an iPhone 15 Pro (iOS 27, no passcode): at the set time the link opened the guest and its Console Log said "the page took ifizbox://renew-host", with the phone unlocked and with the screen locked.

## Widget

Home Screen (small) and Lock Screen (circular, inline): the update count, from iFizBox's last check. Jailbreak: also
the daily background check (the `ifizbox-upgrades` daemon), whichever is newer. It needs the App Group `group.com.ryha.ifizbox`; a
sideload signer whose profile has none leaves it at "Open iFizBox".
