// F514: an AltStore app whose source copy is a whole major version behind the App Store's (BeReal 0.31 vs 3.x): in a
// list its version is red and "Older than the App Store's 3.2" stands under its name (the app page says it in a footer,
// altstore.js). The App Store's version comes with the batch lookup (core/applookup.js storeRatingsLoader), asked for the
// rows of a list as they are drawn, through one paced queue (B760); the rows are drawn again when the answer is in.
// SPDX-License-Identifier: GPL-3.0-or-later
import { majorsBehind, isBundleId, BATCH } from "../core/applookup.js";
import { storeLookup } from "../catalog.js";
import { settings } from "../settings-store.js";

// The App Store's version when `row`'s copy is a whole major version behind it, else null. `info`: the batch lookup's
// [average, count, App Store name, App Store version] for the row's bundle ID. A modded app keeps the original's bundle
// ID, and the version check goes by bundle ID alone, like the app page's footer; only the ratings need the name (F457).
export function olderThanStore(row, info) {
  if (!row?.bundle || !Array.isArray(info) || !info[3]) return null;
  return majorsBehind(row.version, info[3]) ? String(info[3]) : null;
}

export const olderLine = (storeVersion) => `Older than the App Store's ${storeVersion}`;

const idOf = (row) => (row?.bundle && isBundleId(row.bundle) ? row.bundle.toLowerCase() : null);
const call = (fns) => { for (const f of fns) { try { f(); } catch { /* one list's error stops no other */ } } };
const always = () => true;

// B760: the one way lists ask the App Store: BATCH ids a request and at most `perMinute` requests (Apple allows an
// address about 20, and app pages ask too), one at a time. Two lines: what rows on screen need (ask/get, newest first,
// at most `room` ids) and what a filter or Popular needs of a whole list (bulk/bulkGet, only while its asker's
// `wanted()`); a request that the first doesn't fill is filled from the second. `gather` ms: how long a request that isn't full waits for more ids.
// `lookup()` -> core/applookup.js storeRatingsLoader's load (with known).
// B762: a third line, turn(), for requests of someone else's (the category lookups, core/appstore.js): sent when the two
// lines are empty, leaving `spare` of the minute's requests for rows that turn up meanwhile.
export function storeQueue({ lookup, perMinute = 15, spare = 5, wait = 30000, retryAfter = 30000, tries = 3, gather = 0, room = 4 * BATCH,
  now = () => Date.now(), sleep = (ms) => new Promise((done) => { setTimeout(done, ms)?.unref?.(); }) }) { // unref: a node test's process ends with a pause pending
  let load = null, near = [], all = [], flight = new Set(), running = false, sent = [];
  const others = []; // turn()'s line
  let wake = null; // ends the wait of turn()'s line when rows or a list ask
  const askers = new Map(); // id in the second line -> the wanted() of each who asked for it
  const wanted = (id) => [...(askers.get(id) ?? [])].some((f) => f());
  const failed = new Map(); // id -> [requests with no answer, when the last was]
  const waiting = new Map(); // id -> what to run once it is answered or given up
  const listeners = new Set();
  const known = (id) => load?.known(id);
  const due = (id) => !load || load.due(id);
  const givenUp = (id) => (failed.get(id)?.[0] ?? 0) >= tries && now() - failed.get(id)[1] < 10 * 60000;
  const queued = (id) => flight.has(id) || near.includes(id);
  const ready = async () => { try { load ??= await lookup(); } catch { /* asked again next time */ } };
  const listen = (id, f) => { if (f) (waiting.get(id) ?? waiting.set(id, new Set()).get(id)).add(f); };
  const settle = (ids) => {
    const fns = new Set();
    for (const id of ids) { for (const f of waiting.get(id) ?? []) fns.add(f); waiting.delete(id); }
    call(fns);
  };
  // answered meanwhile (another lookup, or the answers kept from before): out of both lines
  const prune = () => {
    const answered = near.filter((id) => !due(id));
    near = near.filter(due);
    all = all.filter(due);
    settle(answered);
  };

  async function run() {
    if (running) return;
    running = true;
    try {
      const late = !load;
      await ready();
      if (!load) { settle(near.splice(0)); for (const o of others.splice(0)) o.done(); return; }
      if (late) call([...listeners]); // the answers kept from before
      for (;;) {
        prune();
        const listed = near.length > 0 || all.some(wanted);
        if (!listed && !others.length) break;
        sent = sent.filter((at) => now() - at < 60000);
        const limit = listed ? perMinute : Math.max(1, perMinute - spare);
        if (sent.length >= limit) {
          const pause = sleep(sent[sent.length - limit] + 60000 - now());
          await (listed ? pause : Promise.race([pause, new Promise((done) => { wake = done; })]));
          wake = null;
          continue;
        }
        if (!listed) { await other(others.shift()); continue; }
        if (gather && near.length && near.length < BATCH) { await new Promise((done) => setTimeout(done, gather)); prune(); }
        const front = near.splice(0, BATCH);
        const taken = new Set(front);
        for (const id of all) { if (taken.size >= BATCH) break; if (wanted(id)) taken.add(id); }
        all = all.filter((id) => !taken.has(id));
        const part = [...taken];
        if (!part.length) continue;
        flight = taken;
        sent.push(now());
        await load(part, wait);
        flight = new Set();
        const missed = part.filter(due);
        for (const id of missed) failed.set(id, [givenUp(id) ? tries : ((failed.get(id)?.[0] ?? 0) % tries) + 1, now()]);
        // back in line: a row's (or one a row has since waited on) in the first line, a filter's in its own
        const first = new Set(front);
        for (const id of missed.filter((i) => !givenUp(i))) {
          if (!first.has(id) && !waiting.has(id)) all.push(id);
          else if (!near.includes(id)) near.push(id);
        }
        settle(part.filter((id) => !due(id) || givenUp(id)));
        if (missed.length < part.length || missed.some(givenUp)) call([...listeners]); // B763: given up is an answer too
        if (missed.length) await sleep(retryAfter); // offline, or Apple is refusing: don't keep asking
      }
    } finally { running = false; flight = new Set(); }
  }

  // One request of turn()'s line, waited for as long as a lookup is.
  async function other({ send, done }) {
    sent.push(now());
    const answer = Promise.resolve().then(send).catch(() => false);
    done(answer);
    let timer;
    const ok = await Promise.race([answer, new Promise((end) => { timer = setTimeout(end, wait, false); })]);
    clearTimeout(timer);
    if (ok === false) await sleep(retryAfter);
  }

  // `send()` makes one App Store request (false: no answer) when its turn comes -> Promise of what it gives.
  function turn(send) {
    return new Promise((done) => {
      others.push({ send, done });
      run().catch(() => {});
    });
  }

  // Asks for these (lower case) for rows on screen, ahead of what was asked before; `done` runs as they are answered.
  function ask(ids, done) {
    const fresh = [...new Set(ids)].filter((id) => due(id) && !givenUp(id));
    if (!fresh.length) return;
    for (const id of fresh) listen(id, done);
    const front = fresh.filter((id) => !flight.has(id)), first = new Set(front);
    near = [...front, ...near.filter((id) => !first.has(id))];
    if (near.length > room) settle(near.splice(room)); // scrolled far past: asked again if seen again
    wake?.();
    run().catch(() => {});
  }

  // A whole list's ids, the latest one's first.
  function bulk(ids, isWanted) {
    for (const id of ids) (askers.get(id) ?? askers.set(id, new Set()).get(id)).add(isWanted);
    const first = new Set(ids);
    all = [...ids, ...all.filter((id) => !first.has(id))];
    wake?.();
    run().catch(() => {});
  }

  const lower = (ids) => [...new Set((ids ?? []).filter((i) => i && isBundleId(i)).map((i) => String(i).toLowerCase()))];
  const answers = (list) => Object.fromEntries(list.filter((id) => known(id)).map((id) => [id, known(id)]));

  return {
    ready,
    known,
    ask,
    wants: (id) => due(id) && !givenUp(id) && !queued(id),
    // true: `id` is on its way already, and `done` runs when it is in.
    watch(id, done) { if (!queued(id)) return false; listen(id, done); return true; },
    // -> Promise<{ <bundle id, lower case>: the batch lookup's entry }>, the ones the App Store knows.
    get(ids) {
      const list = lower(ids);
      return new Promise((resolve) => {
        const check = () => { if (list.every((id) => !waiting.get(id)?.has(check))) resolve(answers(list)); };
        ask(list, check);
        check();
      });
    },
    bulk,
    turn,
    // B761: get() for more ids than rows on screen: asked as a whole list, and answered with what is in after `ms` at
    // the latest; the rest are still asked for, and there next time.
    // B763: `late()` then runs once, when the rest are all in or given up.
    async bulkGet(ids, ms, late) {
      const list = lower(ids);
      await ready();
      const settled = () => list.every((id) => !due(id) || givenUp(id));
      if (!settled()) {
        await new Promise((resolve) => {
          const end = () => { clearTimeout(timer); listeners.delete(check); resolve(); };
          const check = () => { if (settled()) end(); };
          const timer = setTimeout(end, ms);
          listeners.add(check);
          bulk(list.filter(due), always);
        });
        if (late && !settled()) {
          const after = () => { if (settled()) { listeners.delete(after); late(); } };
          listeners.add(after);
        }
      }
      return answers(list);
    },
    givenUp,
    due,
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}

// The app's one queue: every list, badge and row picture asks through it.
export const storeAsk = storeQueue({ lookup: storeLookup, gather: 200 });

// F514, B760: a list's older-version marks: -> { list(rows), see(row), versionOf(row) }. Only rows that are drawn are
// asked for (`see`), each with the rows around it to fill the request; `done` runs when answers came in (draw the rows
// again). Judged per row: two sources list one app in two versions.
export function olderWatcher(queue, done) {
  let rows = [], at = null;
  return {
    list(next) { rows = next; at = null; },
    versionOf: (row) => (idOf(row) ? olderThanStore(row, queue.known(idOf(row))) : null),
    see(row) {
      const id = idOf(row);
      if (!id || queue.watch(id, done) || !queue.wants(id)) return;
      at ??= new Map(rows.map((r, i) => [r, i]));
      const i = at.get(row);
      const ids = new Set([id]);
      for (let d = 1; i != null && d < 4 * BATCH && ids.size < BATCH && (i + d < rows.length || i >= d); d++) {
        for (const r of [rows[i + d], rows[i - d]]) {
          const near = idOf(r);
          if (near && ids.size < BATCH && queue.wants(near)) ids.add(near);
        }
      }
      queue.ask([...ids], done);
    },
  };
}

// F618: Hide Outdated Apps (the Filter panel's switch, one of the shared list filters): an app olderThanStore is left out
// of a list. A filter needs the App Store's version of every app in the list, not only of the rows on screen, so the
// ones with no kept answer are asked for in the background, through the paced queue (storeQueue), the latest list's
// first. Apps with no answer (yet) stay.
//   -> { active(), ready(), rows(rows, limit), subscribe(f) -> unsubscribe }; f() runs as answers come in.
// `active()` -> the switch is on; `queue`: the app's one, else its own from the other options.
export function outdatedFilter({ active, queue = null, ...options }) {
  queue ??= storeQueue(options);
  return {
    active,
    ready: queue.ready,
    // `rows` without the outdated ones, the first `limit` of them; asks for those of them with no answer yet.
    rows(rows, limit = Infinity) {
      if (!active()) return limit < rows.length ? rows.slice(0, limit) : rows;
      const hidden = [];
      let out = rows.filter((r) => {
        const id = idOf(r), old = id && olderThanStore(r, queue.known(id));
        if (old) hidden.push(r);
        return !old;
      });
      if (limit < out.length) out = out.slice(0, limit);
      // the hidden ones too: an old answer is asked for again, or they would stay hidden on it
      const ask = [...new Set([...out, ...hidden].map(idOf).filter((id) => id && queue.due(id) && !queue.givenUp(id)))];
      if (ask.length) queue.bulk(ask, active);
      return out;
    },
    subscribe: queue.subscribe,
  };
}

// The app's one: every list with a Filter button goes by it.
export const outdated = outdatedFilter({ queue: storeAsk, active: () => settings.listFilters.get().hideOutdated === true });
