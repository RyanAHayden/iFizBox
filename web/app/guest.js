// B797: whether the app runs as a guest inside LiveContainer. The shell marks the page before first paint
// (native/Sources/App.swift, from sign/HostBundle.swift inGuest); the website and a Home Screen app carry no mark.
// SPDX-License-Identifier: GPL-3.0-or-later
export const inLiveContainer = (doc = globalThis.document) => doc?.documentElement?.getAttribute?.("data-guest") === "livecontainer";
