# B780: group fix and SecKeyCreateRandomKey

## Done
- `native/groupfix/groupfix.m` hooks `SecKeyCreateRandomKey` and drops `kSecAttrAccessGroup` at the top of the
  parameters and inside `kSecPrivateKeyAttrs` / `kSecPublicKeyAttrs` (only for apps that named keychain groups of
  their own, as with the `SecItem*` calls). Dylib rebuilt, `docs/signing.md` updated.
- `tools/resignprobe/probe.m` has three rows: `key-orig`, `key-priv`, `key-pub`.
- `SignerStamp.groupFixRevision` not raised: no app is known to hit this, so apps get the fix with their next
  re-sign instead of all being listed under Needs Re-sign.

## Check (iPhone 15 Pro, website signer, identity A)
- Before the fix, main's dylib (`SIGNER_REPO=<main checkout> tools/resignprobe/run.sh B780 web A`): FAILED on main,
  `key-orig`, `key-priv`, `key-pub` each `read -25300, create -34018 group ABCDE12345.com.ryha.ifizbox.probe`.
- After, this branch's dylib: the three rows `NEW`; after a relaunch (`run.sh B780 check`) all `kept`, in
  `S8NFX3A2LT.com.ryha.ifizbox.probe`.
- Probe uninstalled, phone unlocked and released. Its three test keys stay in the test phone's keychain.

## Not verified
- The app's own (native) signer was not run with the probe: it injects the same committed dylib.
- No store app was seen calling this with its original group; YouTube only imports the function.
