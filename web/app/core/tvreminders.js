// F627: Apple TV apps can only be signed and sent while iFizBox is open (the signing runs in the page, and a tvOS IPA
// is too much for a background task's time), so the sideload app schedules notifications ahead that ask for it to be
// opened. This is when, and what they say; native/Sources/AppleTVReminder.swift only schedules them.
// SPDX-License-Identifier: GPL-3.0-or-later
import { NAME } from "../brand.js";

const HOUR = 3600000, DAY = 24 * HOUR;
/** How many wait at once (AppleTVReminder.ids): iOS keeps 64 for the whole app. */
export const MAX_REMINDERS = 20;

/** `ms`, or the next 10:00 when that falls at night (before 10:00 or from 20:00). Never earlier than `ms`. */
export function daytime(ms) {
  const d = new Date(ms);
  if (d.getHours() >= 20) d.setDate(d.getDate() + 1);
  else if (d.getHours() >= 10) return ms;
  return d.setHours(10, 0, 0, 0);
}

const calendarDays = (from, to) => Math.round((new Date(to).setHours(0, 0, 0, 0) - new Date(from).setHours(0, 0, 0, 0)) / DAY);

function words(tv, apps, at) {
  const days = calendarDays(at, Math.min(...apps.map((a) => a.expires)));
  const when = days <= 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  const [one, two] = apps.map((a) => a.name);
  const what = apps.length === 1 ? one : apps.length === 2 ? `${one} and ${two}` : `${one} and ${apps.length - 1} other apps`;
  return { title: "Re-sign Apple TV Apps",
    body: `${what} ${apps.length === 1 ? "stops" : "stop"} opening on ${tv.name} ${when}. Open ${NAME} on the same Wi-Fi as the Apple TV.` };
}

/**
 * The notifications to have waiting: for each app iFizBox installed that a TV still has, one once it is due for its
 * re-sign (`days` before it expires: opening iFizBox then signs it) and one the day before (both past, on the last
 * day: one in an hour); those of one TV on one day are one. `state`: screens/appletv.js readState(); `days`: Re-sign Reminder's, 0 = none; `href(id)`: the TV's page.
 * -> [{at (ms), title, body, url}], soonest first.
 */
export function tvReminders(state, { days, now = Date.now(), href }) {
  if (!(days > 0)) return [];
  const groups = new Map();
  for (const tv of state.tvs) {
    const on = state.apps[tv.id];
    for (const [bundleID, r] of Object.entries(state.installs[tv.id] ?? {})) {
      const expires = Date.parse(r.expires);
      if (!(expires > now) || (on && !on.some((a) => a.bundleID === bundleID))) continue;
      let moments = [...new Set([daytime(expires - days * DAY), daytime(expires - DAY)])].filter((at) => at > now && at < expires);
      // Both gone and still not re-signed (opened away from the TV's Wi-Fi in the last day): once more, in an hour.
      if (!moments.length && expires - now <= DAY) moments = [daytime(now + HOUR)].filter((at) => at < expires);
      for (const at of moments) {
        const key = `${tv.id} ${new Date(at).toDateString()}`;
        const g = groups.get(key) ?? { tv, at, apps: [] };
        g.at = Math.max(g.at, at); // by then all of them are due
        g.apps.push({ name: r.name, expires });
        groups.set(key, g);
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.at - b.at).slice(0, MAX_REMINDERS)
    .map((g) => ({ at: g.at, ...words(g.tv, g.apps.sort((a, b) => a.expires - b.expires), g.at), url: href(g.tv.id) }));
}
