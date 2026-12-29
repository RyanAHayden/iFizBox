# B791: certificate serial with a leading zero digit

## Cause
certSerial (web/app/core/freecert.js) only removed leading "00" bytes. A first byte below 0x10 gave "0D2D..."; Apple's list says "D2D...". certificate() and savedCertListed (web/app/core/freeroute.js) compared exactly, so Refresh Profile asked to revoke a still-live certificate.

## Reproduced before the fix
New test "B791: a serial starting with a zero digit matches Apple's" (web/app/core/freeroute.test.js) FAILED on main's code (node --test: actual '0D2D', expected 'D2D'). After the fix, node --test web/app/core/freeroute.test.js passes 37 of 37.

## Why R30's check missed it
R30 was feasibility research: no serial comparison code existed yet, and its notes never mention serials. The later B478 test, which said Apple's serial is the same hex as certSerial(), used a serial starting 0x6C, with no leading zero.

## Fix
- certSerial drops leading zero digits.
- freeroute.js compares both sides without them, so records already saved as "0D2D" still match.
- One older assertion expecting "0F0E" now expects "F0E".
- ASC.swift serialHex, asc.js, settings.js and sameSerial already dropped them.
- Added release-notes/B791.md.

## Tried that failed
Writing this journal under the plan checkout was refused by the worktree fence, so it is in the worktree's journal/.

## Not verified
- No live Apple developer account check that Apple's list drops the zero (taken from the report and the native code); the fix compares both sides without zeros, so it holds either way.
- No Chromium or phone check: pure logic in web/app/core, covered by node --test.
