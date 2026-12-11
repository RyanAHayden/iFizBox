# R122: weekly renewal of LiveContainer by a Shortcuts automation

## Question

Can a Personal Automation (Time of Day, Run Immediately) that opens
`livecontainer://livecontainer-launch?bundle-name=com.ryha.ifizbox.app` make the guest iFizBox re-sign and reinstall
LiveContainer with a fresh profile, unattended, on iOS 27?

## Finding (from the code and R120's journal; no phone run)

The premise fails before any phone case matters: **launching the guest does not renew anything.** The URL only opens the
guest. Nothing in the app re-signs on launch: `web/app/incoming.js` handles `ifizbox://` links for install, import,
free-id, account, package, add, shared and the tabs, and `install` always asks in an alert. In R120 the self-update was
a `library.install` call made by hand over Web Inspector. LiveContainer's launch URL can pass a link on to the guest
(`open-url=`), but there is no renew link to pass, and an install alert needs a person.

Other facts the automation hits, taken from R120:

- The host's re-install call never returns (installd ends LiveContainer and the guest); a renewal must wait and re-check.
- The re-sign drops the host's keychain groups, so the guest loses its certificate and pairing after the renewal (F515).
- Pairing and install ran only through LocalDevVPN (off the App Store); the no-route case was never tried.
- The re-sign reused the same profile and expiry, so "fresh profile" was never seen either.

## Cases

| Case | Result |
|---|---|
| Runs unattended on iOS 27 | Not run: nothing to run (no renew action in the guest). |
| Phone locked / unlocked | Not run. |
| No pairing or loopback route (Clash off) | Not run. |
| Guest keeps certificate and pairing after | Expected no, until F515 lands (R120). |

## Queued

- F517: an `ifizbox://renew` link for the guest, with no alert, then the automation can be tested (R124 asks for the same
  test; it should wait on F517).
- F515 (already queued) keeps the keychain groups.

## What I tried that failed

Nothing on a phone. I did not rebuild R120's setup (sign-in with 2FA, zsign of LiveContainer, certificate import, guest
install, pairing): the run would end at "opens the guest and nothing happens".

## Not verified

- Every case above, on the iPhone 15 Pro: there was no renew action to drive, so a run would only show that Shortcuts
  can open the URL (not tried).
- Whether `open-url=` on the launch link reaches the guest's `ifizbox://` handler (from LiveContainer's design, not tried).
