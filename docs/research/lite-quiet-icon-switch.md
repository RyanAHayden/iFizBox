# Private quiet icon switch in Lite on iOS 27

Question: can the Lite app (sideload IPA) change the app icon without the "You have changed the icon" alert by calling the private `-[UIApplication _setAlternateIconName:completionHandler:]`?

Answer: no. iOS still shows "You have changed the icon for “iFizBox”." The private call gives Lite nothing over the public one. So the app keeps its jailbreak-only condition in `AppIcon.apply` (native/Sources/AppIcon.swift), and the Theme footers that mention the alert stay.

Measured on an iPhone 15 Pro, iOS 27, no jailbreak, with a Lite test build that let `AppIcon.apply` use the private call:

- Theme icons (Legal Pad, Sepia), switching back to the primary icon, and an own-icon slot (Icon-owna): the alert appears on each.
- Through the real UI: pick a light theme, then leave the Theme pages. The alert appears. The app only sends the icon when the Theme pages are left, so a tap on the Light page alone shows nothing.
- The call succeeds (`app.icon` replies `quiet: true, changed: true`). Its completion only arrives after OK is tapped. The Home Screen (App Library) icon does change.
- The own-icon slot was checked by switching straight to the bundle's own-icon slot (the slots run Icon-owna to Icon-ownh), which holds its placeholder picture, through a temporary bridge method. The self re-sign that puts a user's picture in a slot was not run.
- Seen once: after a reinstall and many switches, every switch (theme sets too) failed with "Resource temporarily unavailable" until the phone restarted. Cause not known.
- The jailbreak app on iPhone 7 (iOS 15.8.8) switches with no alert using the same call. Whether the iOS version or the signing causes the difference was not separated.

Not verified:

- The real own-picture flow through Lite's self re-sign. It would upload a signed test build to ifizbox.com; the slot switch covers the same Apple call.
- Whether Lite on iOS 15 or 26 would be quiet. Only iOS 27 was on hand for Lite.
