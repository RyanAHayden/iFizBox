// Whether a name is written in a script this person likely can't read: not one of their device's languages', and not one
// they typed in the search themselves.
// SPDX-License-Identifier: GPL-3.0-or-later
const SCRIPTS = [
  [/\p{Script=Han}/u, ["zh", "ja"]], [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, ["ja"]], [/\p{Script=Hangul}/u, ["ko"]],
  [/\p{Script=Cyrillic}/u, ["ru", "uk", "be", "bg", "sr", "mk", "kk", "ky", "mn"]], [/\p{Script=Arabic}/u, ["ar", "fa", "ur"]],
  [/\p{Script=Hebrew}/u, ["he", "yi"]], [/\p{Script=Thai}/u, ["th"]], [/\p{Script=Greek}/u, ["el"]], [/\p{Script=Devanagari}/u, ["hi", "mr", "ne"]],
];
export function foreignName(name, query = "", langs = globalThis.navigator?.languages ?? ["en"]) {
  const mine = langs.map((l) => String(l).toLowerCase().split("-")[0]);
  return SCRIPTS.some(([re, of]) => re.test(name) && !re.test(query) && !of.some((l) => mine.includes(l)));
}
