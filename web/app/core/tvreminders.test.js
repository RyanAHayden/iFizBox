// F627: when the "open iFizBox to re-sign your Apple TV apps" notifications come, and what they say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { daytime, tvReminders, MAX_REMINDERS } from "./tvreminders.js";

// local times, so the tests hold in any time zone
const at = (day, hour = 12, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
const NOW = at(1);
const iso = (ms) => new Date(ms).toISOString();
const href = (id) => `#/home/appletv/${id}`;
const state = (apps, extra = {}) => ({
  tvs: [{ id: "a", name: "Den" }],
  apps: {},
  installs: { a: Object.fromEntries(apps.map(([name, expires]) => [name, { name, expires: iso(expires) }])) },
  ...extra,
});
const get = (s, days = 2) => tvReminders(s, { days, now: NOW, href });

test("daytime: a night time moves on to 10:00, never back", () => {
  assert.equal(daytime(at(3, 3)), at(3, 10));
  assert.equal(daytime(at(3, 10)), at(3, 10));
  assert.equal(daytime(at(3, 19, 59)), at(3, 19, 59));
  assert.equal(daytime(at(3, 22)), at(4, 10));
});

test("one when the app is due for its re-sign, one the day before it stops", () => {
  const got = get(state([["Kodi", at(8, 15)]]));
  assert.deepEqual(got.map((n) => [n.at, n.url]), [[at(6, 15), "#/home/appletv/a"], [at(7, 15), "#/home/appletv/a"]]);
  assert.match(got[0].body, /^Kodi stops opening on Den in 2 days\. Open \S+ on the same Wi-Fi as the Apple TV\.$/);
  assert.match(got[1].body, /^Kodi stops opening on Den tomorrow\./);
  assert.equal(get(state([["Kodi", at(8, 15)]]), 1).length, 1);
});

test("apps of one TV due the same day are one notification, after the last of them is due", () => {
  const got = get(state([["Kodi", at(8, 15)], ["Stremio", at(8, 14)], ["VLC", at(8, 16)]]), 1);
  assert.deepEqual(got.map((n) => n.at), [at(7, 16)]);
  assert.match(got[0].body, /^Stremio and 2 other apps stop opening on Den tomorrow\./);
});

test("none when Re-sign Reminder is off, expired, undated or deleted from the TV; a past moment is left out", () => {
  assert.deepEqual(get(state([["Kodi", at(8)]]), 0), []);
  assert.deepEqual(get(state([["gone", at(1, 9)]])), []);
  assert.deepEqual(get({ tvs: [{ id: "a", name: "Den" }], apps: {}, installs: { a: { x: { name: "x", expires: null } } } }), []);
  assert.deepEqual(get(state([["Kodi", at(8)]], { apps: { a: [] } })), []);
  assert.deepEqual(get(state([["Kodi", at(3, 11)]])).map((n) => n.at), [at(2, 11)]);
});

test("opened in the last day with both moments gone: once more in an hour, if it still runs then", () => {
  assert.deepEqual(get(state([["Kodi", at(2, 11)]])).map((n) => n.at), [at(1, 13)]);
  assert.deepEqual(get(state([["Kodi", at(1, 12, 30)]])), []);
});

test("the soonest are kept", () => {
  const many = Array.from({ length: 30 }, (_, i) => [`app${i}`, at(40 - i)]);
  const got = get(state(many), 1);
  assert.equal(got.length, MAX_REMINDERS);
  assert.equal(got[0].at, at(10));
});
