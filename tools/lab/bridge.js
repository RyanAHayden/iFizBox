// The lab's stand-in for the phone (tools/lab/adapter.py puts it first in index.html's <head>, before the app runs).
// window.__lab: { mode: "jailbreak" | "sideload" | "site", domain, apt: { sources, status }, version }.
// The network is real but read-only: every fetch goes through the lab's own /api. SPDX-License-Identifier: GPL-3.0-or-later
(function () {
  "use strict";
  var L = window.__lab, site = "https://" + L.domain;

  // the app asks the live site for a few things by its full address: the lab answers those itself
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    return realFetch(typeof input === "string" && input.indexOf(site + "/") === 0 ? input.slice(site.length) : input, init);
  };
  // an iPhone's user agent, but for the site opened wide: there it is the PC's page (reload after a width change)
  if (!/iPhone|iPad/.test(navigator.userAgent) && (L.mode !== "site" || innerWidth < 500)) {
    var nav = { platform: "iPhone", maxTouchPoints: 5, vendor: "Apple Computer, Inc.",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1" };
    Object.keys(nav).forEach(function (k) { Object.defineProperty(navigator, k, { get: function () { return nav[k]; }, configurable: true }); });
  }
  if (L.mode === "site") {
    try { if (!localStorage.getItem("ifizbox.firstVisit")) localStorage.setItem("ifizbox.firstVisit", "later"); } catch (e) { /* no storage */ }
    return;
  }

  // as native/Sources/App.swift does at document start
  document.documentElement.setAttribute("data-shell", "app");

  var jb = L.mode === "jailbreak";
  function fail(code, text) { return Object.assign(new Error(text), { code: code }); }
  async function base64(res) {
    var b = new Uint8Array(await res.arrayBuffer()), s = "";
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // the lab's own file for a live-site address (but its public apt repo, /repo), else the URL through the site's proxy
  function get(url, kind) {
    var u = new URL(url);
    if ((u.origin === site && !/^\/repo(\/|$)/.test(u.pathname)) || u.origin === location.origin) return realFetch(u.pathname + u.search);
    return realFetch("/api/fetch?" + new URLSearchParams(kind ? { url: url, kind: kind } : { url: url }));
  }
  var handlers = {
    "apt.sources": function () { return jb ? L.apt.sources : []; },
    "apt.dpkgStatus": function () { return jb ? L.apt.status : null; },
    "apt.installDates": function () { return {}; },
    "apt.autoInstalled": function () { return []; },
    "malware.scan": function () { return { packages: [], files: [] }; },
    "net.fetch": async function (p) {
      var r = await get(p.url);
      return { status: r.status, headers: { "content-type": r.headers.get("content-type") }, body: await base64(r) };
    },
    "net.request": function (p) {
      if (p.method && p.method !== "GET") throw fail("network", "the lab sends nothing out");
      return handlers["net.fetch"](p);
    },
    "net.packages": async function (p) {
      var r = await get(p.dir, "packages");
      if (r.ok) return { text: await r.text(), source: p.dir };
      var e = await r.json().catch(function () { return {}; });
      throw fail(e.code || "network", e.error || "HTTP " + r.status);
    },
    "net.icon": async function (p) {
      var r = await get(p.url);
      if (!r.ok) throw fail("not_found", "HTTP " + r.status);
      return { type: r.headers.get("content-type"), body: await base64(r) };
    },
    "app.info": function () {
      return { version: L.version, build: "", ios: "26.0", jailbreak: jb ? "rootless" : null, mode: L.mode, machine: "iPhone17,1", cf: 2000, markers: [] };
    },
    "apps.isInstalled": function (p) {
      return { installed: Object.fromEntries((p.bundleIds || []).map(function (b) { return [b, false]; })) };
    },
    "library.list": function () { return { identity: false, ipas: [] }; },
    "links.status": function () { return { available: false, apps: {} }; },
    "helper.run": function (p) { return { code: 64, stdout: "", stderr: ((p.words || [])[0] || "helper") + ": not run in the lab\n" }; },
  };
  window.ifizboxApp = true;
  window.ifizboxNative = {
    mode: L.mode,
    jailbreak: jb ? "rootless" : null,
    call: async function (method, params) { var h = handlers[method]; return (h ? await h(params || {}) : null) ?? null; },
    emit: function () {},
    helper: function (words) { return this.call("helper.run", { words: [].slice.call(words).map(String) }); },
    dpkgStatus: function () { return this.call("apt.dpkgStatus"); },
  };
})();
