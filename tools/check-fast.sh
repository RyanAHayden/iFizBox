#!/usr/bin/env bash
# T187: the whole-tree guard tests, alone, in seconds: the ones that fail in a merge because a task changed one file and
# never ran the gate. A task runs this before `done` (its pre-done hook, AGENTS.md); tools/check.sh runs them again.
#   brand and asset names (no old name, no com.ryha ID but the brand's), the startup module cap, the look-only CSS
#   (theme/palette/era stylesheets), the storage keys, the bridge contract (T290: page calls and Swift handlers match).
set -euo pipefail
cd "$(dirname "$0")/.."

PY=python3
fail=0

# Python guards: one unittest module each.
for t in native/test_brand.py native/test_assetnames.py native/test_bridge_contract.py; do
  (cd "$(dirname "$t")" && "$PY" -m unittest -q "$(basename "${t%.py}")") || { echo "check-fast: $t failed"; fail=1; }
done

# JS guards: node's own runner, no browser.
out=$(mktemp)
node --test \
  web/app/module-graph.test.js \
  web/app/core/storagekeys.test.js \
  web/app/theme-palette.test.js \
  web/app/palettes.test.js \
  web/app/ios6-css.test.js \
  web/app/native-controls.test.js >"$out" 2>&1 || { grep -E "^not ok|^# fail|Error|error:" "$out" | head -30; echo "check-fast: a web guard test failed"; fail=1; }
rm -f "$out"

# T235: tweak verdicts (INFO_V, INSPECT_V in web/app/screens/tweaks.js): a task that bumps a version runs the tweak tests too.
out=$(mktemp)
node --test \
  web/app/screens/tweaks*.test.js \
  web/app/screens/tweakrow.test.js \
  web/app/core/tweaks*.test.js \
  web/app/core/tweakindex*.test.js \
  web/app/websign-tweaks.test.js >"$out" 2>&1 || { grep -E "^not ok|^# fail|Error|error:" "$out" | head -30; echo "check-fast: a tweak-verdict test failed"; fail=1; }
rm -f "$out"

if [ "$fail" != 0 ]; then echo "check-fast: FAILED"; exit 1; fi
echo "check-fast: ok"
