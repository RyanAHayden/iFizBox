# B734: a held free certificate always shows the Free Apple ID group

This journal is in the worktree: writing to the plan clone's journal folder was refused by the worktree guard.

## The bug
Seen by the user on the iPhone 15 Pro (1.6.0): after iFizBox was removed and installed again, the Keychain still held
the free Apple ID's certificate but localStorage `ifizbox.freeid` was gone, so Certificate had no Free Apple ID group
and the Sign In Needed alert's Open led nowhere.

## Why F254's check missed it
F254/F254j were website-only (no Keychain; their tests cover the website layout: the group only while there is no
certificate). The app's group came with F444, whose review fix (80bcf5d23) keyed it on the saved record's serial. Its
tests only fed it a record that is present, and the B474 test expects "no record, so no group" (for an identity with no
profile). Nothing tested the Keychain outliving the app's storage.

## Reproduced before the fix (failing on main's code)
- New node test `B734: a held free certificate shows the Free Apple ID group with no saved record`
  (free-apple-id.test.js) FAILED on main's code before the fix: `layout("sideload", kept).includes("free")` was false.
- Chromium (`tools/smoke/open.mjs`, `--mode sideload`, 390 wide, fake `signing.status` with `profile.free` true, empty
  storage), `settings/signing/certificate`: headers were "Certificate | Provisioning Profile | Apple Developer Account".

## Fix
`freeInUse()` (settings.js) is also true when the identity's profile is free (`freeProfile`, core/signing.js). The
jailbreak layout still never has the group. With no record the Free Apple ID page already opens on the sign-in form.

## After
The test passes (free-apple-id.test.js + settings.test.js: 60/60). Same Chromium run: "... | Free Apple ID" with the
Use a Free Apple ID row; tapping it opens Sign In With a Free Apple ID.

## Follow-up
The alert says "tap Sign In Again" while the form's button is Sign In. B735 (open, after this task) rewrites the same
prompt, so the wording is noted there instead of filing a second task.

## Not verified
- Not run on the iPhone 15 Pro: a web-only rule change, which AGENTS.md checks with Chromium and `node --test`; the
  shell already sends `profile.free` (SignBridge.swift).
- A real sign-in from that form.
