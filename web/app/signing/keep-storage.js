// F647: Safari deletes a website's IndexedDB and localStorage after 7 days of Safari use without a visit, so the
// website asks to keep them and, in a Safari tab, says so while it isn't granted (docs/spare/R164.md). The apps keep
// their certificate and Account key in the Keychain: nothing here is for them.
//
//   askToKeep({ storage })               after a certificate, Account key or IPA is saved: navigator.storage.persist(),
//                                        once a visit, not when already kept; never rejects, safe not to await
//   keepWarning({ storage, win })        the certificate group's footer, or null when there is nothing to warn of
// SPDX-License-Identifier: GPL-3.0-or-later
import { isStandaloneWeb } from "../launch.js";
import { NAME } from "../brand.js";

export const KEEP_WARNING = `Safari may delete your certificate. Add ${NAME} to the Home Screen first, then import it there.`;

const asked = new WeakMap(); // StorageManager -> the one ask, so one a visit

export function askToKeep({ storage = globalThis.navigator?.storage } = {}) {
  if (!storage?.persist) return Promise.resolve();
  if (!asked.has(storage)) {
    asked.set(storage, (async () => {
      try { if (!(await storage.persisted?.())) await storage.persist(); } catch { /* refused: the footer says so */ }
    })());
  }
  return asked.get(storage);
}

// A Safari tab on an iPhone or iPad (an iPad says Macintosh, but has touch): the warning names Safari and the Home
// Screen, so not other browsers, nor a desktop.
function safariTab(win) {
  if (win.ifizboxApp || win.ifizboxNative) return false; // the apps keep the certificate in the Keychain
  const nav = win.navigator ?? {};
  const ua = String(nav.userAgent ?? "");
  if (!/iPhone|iPad|iPod/.test(ua) && !(/Macintosh/.test(ua) && nav.maxTouchPoints > 1)) return false;
  return /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) && !isStandaloneWeb(win);
}

export async function keepWarning({ storage = globalThis.navigator?.storage, win = globalThis } = {}) {
  if (!safariTab(win)) return null;
  await asked.get(storage); // the page redraws right after an import: wait for that ask's answer
  let kept = false;
  try { kept = Boolean(await storage?.persisted?.()); } catch { /* can't tell: warn */ }
  return kept ? null : KEEP_WARNING;
}
