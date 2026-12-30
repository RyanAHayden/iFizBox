// F649a: what core/appbuilds.js needs to judge Which Build?'s choices: this iPhone's iOS, and each IPA's own
// Info.plist (/api/ipainfo, kept on the device). Importing this file hands them in. SPDX-License-Identifier: GPL-3.0-or-later
//
//   readBuilds(urls, { get, store, wait, hud }) -> Promise<Map url -> info> of the answers in within `wait` ms; a slower
//                                                  one is still kept for next time. A spinner after `show` ms.
import { setBuildEnv } from "../core/appbuilds.js";
import { checkIpa, ipaInfoUrl } from "../core/ipainfo.js";
import { PUBLIC_SITE } from "../core/handoff.js";
import { getBackend } from "../backend.js";
import { currentDevice } from "../device.js";
import { showHUD } from "../nav/hud.js";

const WAIT_MS = 6000;
const SHOW_MS = 300;

const askWorker = (url) => globalThis.fetch(ipaInfoUrl(url, getBackend().kind === "http" ? "" : PUBLIC_SITE)).then((r) => r.json());

function local() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export async function readBuilds(urls, { get = askWorker, store = local(), wait = WAIT_MS, show = SHOW_MS,
  hud = () => (globalThis.document ? showHUD("Loading") : null) } = {}) {
  const got = new Map();
  if (!urls?.length) return got;
  let spinner = null, late = null;
  const shown = setTimeout(() => { spinner = hud(); }, show);
  const all = Promise.all(urls.map((u) => checkIpa(u, { get, store })
    .then((info) => { if (info) got.set(u, info); }, () => {})));
  await Promise.race([all, new Promise((done) => { late = setTimeout(done, wait); })]);
  clearTimeout(shown);
  clearTimeout(late);
  spinner?.(); // showHUD's hide
  return got;
}

setBuildEnv({ ios: () => { try { return currentDevice().ios; } catch { return null; } }, read: readBuilds });
