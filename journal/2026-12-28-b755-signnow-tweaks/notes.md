# B755: Sign Now and Save Signed IPA sign the kept tweaks

## Done (2026-12-28)
- Bug: on an IPA's page (and the held row's sheet), Sign Now and Save Signed IPA signed only the tweaks saved in the IPA's Sign Options, so tweaks added with Add to App while the page wasn't open were left out.
- Before the fix, on main's code, the new test `web/app/screens/myipas-signnow-tweaks.test.js` failed: Sign Now called only `library.sign` (expected `library.options`, `library.sign`); Save Signed IPA with a signed copy called only `library.export` (expected `library.options`, `library.sign`, `library.export`). The third test (no kept tweaks) passes before and after.
- Fix: `saveKeptTweaks` is exported from `web/app/signing/library.js`; `signNow` and `saveSigned` in `web/app/screens/myipas.js` call it first. Saving options drops a signed copy made with others (`native/sign/Library.swift` `setOptions`), so Save Signed IPA signs that one again without asking. An IPA never signed still gets the "Sign and Save" sheet.
- After the fix all 3 tests pass.
- Failed on the way: the fake DOM does not parse `innerHTML`, so the HUD crashed (the test adds its parts by hand). A first version saved the options twice from Save Signed IPA.
- Not covered: removing all kept tweaks does not clear them from Sign Options (nothing kept leaves the options alone, as Install does).
- Spec review skipped: under 200 changed lines, no long-form brief.
- The journal is here and not in the plan repo: a hook refused writes outside the worktree.

## Not verified
- Not run on a real iPhone or the Simulator. The change calls the same native `library.options` and `library.sign` that Install already uses; the test's fake library mimics `setOptions` dropping the signed copy.
