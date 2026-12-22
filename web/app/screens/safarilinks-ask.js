// F603: the install runs' hook for the "Open <app> Links in <app>?" alert. screens/safarilinks.js (askOpenLinks) holds the
// rules; it loads only when a run ends in the sideload app (the startup module limit), and never breaks the run.
// SPDX-License-Identifier: GPL-3.0-or-later
import { detectMode } from "../core/settings.js";

export function askLinksLater(rows, { mode = detectMode(), ask } = {}) {
  if (mode !== "sideload" || !rows?.some((r) => r.state === "installed")) return null;
  return (ask ? Promise.resolve(ask(rows)) : import("./safarilinks.js").then((m) => m.askOpenLinks(rows))).catch(() => []);
}
