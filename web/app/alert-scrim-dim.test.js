// B596: the alert dim matches the 4S (ref/4s/screens cydia-about vs cydia-home): about 37% black at the centre, 49% at the edges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('./sources.css', import.meta.url), 'utf8');
const look = css.slice(css.indexOf('==== look-only {'));
const rule = look.match(/\.alert-scrim\s*\{([^}]*)\}/)[1];

test('alert scrim: radial dim at the 4S alphas', () => {
  assert.match(rule, /radial-gradient\(ellipse at center, rgba\(0,0,0,\.37\), rgba\(0,0,0,\.49\) 70%\)/);
  // flat bands outside the middle screen; no colour layer under the radial one (it would stack to ~.7)
  assert.match(rule, /top \/ 100% 100vh no-repeat/);
  assert.match(rule, /bottom \/ 100% 100vh no-repeat/);
  assert.doesNotMatch(rule, /no-repeat,\s*rgba\(/);
});
