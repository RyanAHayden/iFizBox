// F619: source trust votes on screen (concept K22, option B). The rules and the server calls are core/sourcevotes.js;
// styles: sources.css (.vote-share, .source-vote).
//
//   voteGroup(source, { onChange })  -> the source page's "Do You Trust This Source?" group (Trust / Don't Trust, one
//                                       tap, tap again to take it back), or null for a private address
//   labelShare(li, source)           "96% trust it" at the start of a row's subtitle (after its trust pill), amber
//                                    under 75%; nothing until 10 people voted
//   shareFor(source, { wait })       -> Promise<{ trust, total, pct } | null>, for the Unknown Source question
//   castQuietly(source, trust)       the hold menu's Trust Source / Stop Trusting and Add & Trust: the same vote,
//                                    best effort (the local trust mark is the caller's)
//
// A vote for Trust also marks the source Trusted on this device; Don't Trust or taking it back unmarks it. Every
// result comes from one read of all sources, so showing one never names it to the server.
import { el, grouped } from "../nav/ui.js";
import { showAlert } from "../nav/alert.js";
import { rowIcon } from "../icons/rowicons.js";
import { detectMode } from "../core/settings.js";
import { reviewsBase } from "../core/reviews.js";
import { loadTrusted, setTrusted, trustOf } from "../core/trust.js";
import { votePlace, votesApi, loadVotes, saveVote, sharePct, isLow, shareText, resultText, MIN_VOTES } from "../core/sourcevotes.js";

const local = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const KEEP = 5 * 60 * 1000, RETRY = 30 * 1000;
export const ASK_WAIT = 1500;

//   voting.enabled   false under node (tests switch it on with their own api), so tests never reach the server
export const voting = {
  enabled: typeof globalThis.process?.versions?.node !== "string",
  api: () => votesApi({ base: reviewsBase(detectMode()) }),
};

let answer = null, readAt = 0, failedAt = 0, pending = null;
export function resetVotes() { answer = null; readAt = 0; failedAt = 0; pending = null; }

// -> { off } | { sources } | null (not known: the server couldn't be reached)
export function loadShares(now = Date.now()) {
  if (!voting.enabled || (answer && now - readAt < KEEP) || now - failedAt < RETRY) return Promise.resolve(answer);
  pending ??= Promise.resolve().then(() => voting.api().all()).catch(() => null).then((a) => {
    pending = null;
    if (a) { answer = a; readAt = Date.now(); } else failedAt = Date.now();
    return answer;
  });
  return pending;
}

function shareOf(place) {
  const [trust, total] = answer?.sources?.[place] ?? [];
  return Number(total) >= MIN_VOTES ? { trust: Number(trust), total: Number(total), pct: sharePct(trust, total) } : null;
}

export function shareFor(source, { wait = ASK_WAIT } = {}) {
  const place = votePlace(source);
  if (!place) return Promise.resolve(null);
  let timer = 0;
  return Promise.race([loadShares(), new Promise((r) => { timer = setTimeout(r, wait); })])
    .then(() => { clearTimeout(timer); return shareOf(place); });
}

// ---- rows ------------------------------------------------------------------------------------------------------

// (Re)draws a row's share; sources.js calls it after putting a row's plain subtitle back.
export function paintShare(li) {
  if (!li.dataset.votePlace) return;
  const sub = li.querySelector(".cell-subtitle");
  if (!sub) return;
  const old = sub.querySelector(".vote-share");
  if (old) { old.nextSibling?.remove(); old.remove(); }
  const s = shareOf(li.dataset.votePlace);
  // a row showing why its refresh failed keeps only that (screens/sources.js paintRow)
  if (!s || sub.dataset.error === "1" || sub.textContent.includes(shareText(s.pct))) return;
  const node = el("span", isLow(s.pct) ? "vote-share vote-low" : "vote-share", shareText(s.pct));
  // before the row's own text (the URL, or why it's recommended), after its trust label
  const own = sub.lastChild?.nodeType === 3 ? sub.lastChild : null;
  if (own) { own.before(node); own.before(" · "); } else sub.append(node);
}

export function labelShare(li, source) {
  const place = li ? votePlace(source) : null;
  if (!place) return Promise.resolve();
  li.dataset.votePlace = place;
  paintShare(li);
  return loadShares().then(() => paintShare(li));
}

function repaint(place) {
  for (const li of globalThis.document?.querySelectorAll?.("[data-vote-place]") ?? []) {
    if (li.dataset.votePlace === place) paintShare(li);
  }
}

// ---- voting ----------------------------------------------------------------------------------------------------

// Sends this device's vote (null takes it back), keeping it on the device at once; a refusal puts the old one back.
async function cast(place, trust, storage) {
  const prev = loadVotes(storage)[place] ?? null;
  saveVote(storage, place, trust);
  let res;
  try { res = await voting.api().cast(place, trust); } catch (e) {
    saveVote(storage, place, prev);
    throw e;
  }
  if (answer?.sources) {
    if (res.total != null) answer.sources[place] = [res.trust, res.total];
    else delete answer.sources[place];
  }
  repaint(place);
}

export function castQuietly(source, trust, { storage = local() } = {}) {
  const place = voting.enabled ? votePlace(source) : null;
  if (!place) return Promise.resolve();
  const mine = loadVotes(storage)[place] ?? null;
  // Stop Trusting takes back a Trust vote only; a vote already sent isn't sent again
  if (mine === trust || (trust === null && mine !== true)) return Promise.resolve();
  return cast(place, trust, storage).catch(() => {});
}

const changed = () => globalThis.dispatchEvent?.(new Event("ifizbox:trust"));

export function voteGroup(source, { onChange = () => {}, storage = local(), alert = showAlert } = {}) {
  const place = votePlace(source);
  if (!place) return null;
  const box = el("div", "source-vote");
  let busy = false;
  const mark = (on) => { setTrusted(storage, source, on); onChange(); changed(); };
  const tap = async (choice) => {
    if (busy) return;
    busy = true;
    const next = (loadVotes(storage)[place] ?? null) === choice ? null : choice;
    const was = trustOf(source, { trusted: loadTrusted(storage) }) === "trusted";
    const sent = cast(place, next, storage); // saves it before it answers
    draw();
    mark(next === true);
    try { await sent; } catch (e) {
      mark(was);
      draw();
      await alert({ title: "Vote Not Sent", message: e?.message ?? "Try again later.", buttons: ["OK"] });
    }
    busy = false;
    draw();
  };
  const draw = () => {
    const mine = loadVotes(storage)[place] ?? null;
    const s = shareOf(place);
    const row = (label, icon, choice, n) => ({ label, icon: rowIcon(icon), detail: s ? n.toLocaleString() : "",
      checked: mine === choice, cls: choice ? "vote-trust" : "vote-distrust", onClick: () => tap(choice) });
    box.replaceChildren(grouped([{ header: "Do You Trust This Source?",
      rows: [row("Trust", "srcTrust", true, s?.trust), row("Don't Trust", "srcStatus", false, s ? s.total - s.trust : 0)],
      footer: answer?.sources ? resultText(s?.trust, s?.total) : null }]));
  };
  draw();
  // a server that keeps no votes (an older or self-hosted Worker) takes the group away
  box.ready = loadShares().then((a) => { if (a?.off) box.remove(); else draw(); });
  return box;
}
