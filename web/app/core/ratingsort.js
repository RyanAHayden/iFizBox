// F450: ranking by the stars given here: a list's Rating sort (the Filter panel's Sort > Rating, catalog.refine's
// "rating"; catalog.js loads this only then). Popular's order (core/catalog.js rankPopular) uses the same compare.
// Pure JS.
// SPDX-License-Identifier: GPL-3.0-or-later
//
//   `ratings`: { <package id>: [average, count] } (the review server's GET /reviews, core/reviews.js
//     reviewsApi().ratings()).
//   ratingOf(ratings, id)    -> { avg, count } | null (unrated, or not a rating)        (core/sections.js)
//   compareRatings(x, y)     -> rated before unrated, the highest average first, then the most ratings (core/sections.js)
//   depictionStars(json)     -> [average, count] | null  a Sileo depiction's stars (F450a; count 0 when it names none)
//   withDepiction(ratings, found) -> a new map: ours, plus `found` { id: [average, count] } for ids with none here
//   rankByRating(rows, ratings) -> rows, a new array: by compareRatings, then by name (so unrated last, by name)
//   rankByScore(rows, sort, scores) -> the Popular, Rating and Installs orders over an ordered list (below)
import { compareNames, ratingOf, compareRatings } from "./sections.js";
import { sileoRatings } from "./previews.js";

export { ratingOf, compareRatings };

export function rankByRating(rows, ratings = {}) {
  const at = new Map(rows.map((r) => [r, ratingOf(ratings, r.id)]));
  return [...rows].sort((a, b) => compareRatings(at.get(a), at.get(b)) || compareNames(a, b));
}

// `sort` "popular" (well rated here, then most installed, then the rest: rankPopular's tiers), "rating" or "installs";
// `scores` { ratings, installs } (catalog.js scores). Rows that tie, all the unrated ones too, keep their order.
export const SCORE_SORTS = ["popular", "rating", "installs"];
export function rankByScore(rows, sort, { ratings = {}, installs = {} } = {}, idOf = (r) => r.id) {
  const at = new Map(rows.map((r) => {
    const rating = ratingOf(ratings, idOf(r)), n = Number(installs?.[idOf(r)]) || 0;
    return [r, { rating, n, tier: rating?.count > 5 ? 0 : n > 5 ? 1 : 2 }];
  }));
  const stars = (a, b) => compareRatings(a.rating, b.rating), most = (a, b) => b.n - a.n;
  const by = { rating: stars, installs: most,
    popular: (a, b) => a.tier - b.tier || (a.tier === 1 ? most(a, b) : 0) || stars(a, b) || most(a, b) }[sort];
  return by ? [...rows].sort((a, b) => by(at.get(a), at.get(b))) : rows;
}

export function depictionStars(json) {
  const r = json ? sileoRatings(json) : null;
  return r && Number.isFinite(r.average) && r.average > 0 ? [r.average, r.count ?? 0] : null;
}

export function withDepiction(ratings, found) {
  const out = { ...(ratings || {}) };
  for (const id of Object.keys(found || {})) if (!ratingOf(out, id) && ratingOf(found, id)) out[id] = found[id];
  return out;
}
