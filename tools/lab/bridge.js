// The lab's stand-in for the phone (tools/lab/adapter.py puts it first in index.html's <head>, before the app runs).
// window.__lab: { mode: "jailbreak" | "sideload" | "site", domain, apt: { sources, status }, version }.
// The network is real but read-only: every fetch goes through the lab's own /api. SPDX-License-Identifier: GPL-3.0-or-later
//
// Installs are fake: nothing is downloaded, the steps and percents are timed, and what the "phone" has then (packages
// and apps, by build) is kept in localStorage "lab.phone.<mode>". ifizboxNative.labReset() starts over.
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

  // ---- what is on the phone
  var STORE = "lab.phone." + L.mode;
  // what a jailbroken phone has before its first tweak or IPA
  var BASE = [["ellekit", "ElleKit", "1.1.3", "mobilesubstrate (= 99)"], ["preferenceloader", "PreferenceLoader", "2.2.6", ""],
    ["ai.akemi.appsyncunified", "AppSync Unified", "116.0", ""]].map(function (p) {
    return "Package: " + p[0] + "\nStatus: install ok installed\nSection: Tweaks\nArchitecture: iphoneos-arm64\nVersion: " + p[2] +
      "\nName: " + p[1] + (p[3] ? "\nProvides: " + p[3] : "") + "\nDescription: on the lab's phone from the start";
  });
  var phone = { pkgs: {}, apps: {} }; // pkgs: { id: its status stanza, or null once removed }, apps: { bundle ID: record }
  try { phone = JSON.parse(localStorage.getItem(STORE)) || phone; } catch (e) { /* no storage: this page only */ }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(phone)); } catch (e) { /* as above */ } }
  var field = function (st, name) { return (new RegExp("^" + name + ":[ \\t]*(.*)$", "mi").exec(st) || [])[1] || ""; };
  var lower = function (id) { return String(id).toLowerCase(); };
  function stanzas() {
    var old = L.apt.status.split(/\n\s*\n/).concat(BASE).filter(function (s) { return s.trim() && !(lower(field(s, "Package")) in phone.pkgs); });
    return old.concat(Object.values(phone.pkgs).filter(Boolean));
  }
  function onDisk() { // { id or provided name: version }
    var out = {};
    stanzas().forEach(function (s) {
      if (!/ installed$/.test(field(s, "Status").trim())) return;
      field(s, "Provides").split(",").forEach(function (p) { p = p.trim().split(/[\s(]/)[0]; if (p) out[lower(p)] = out[lower(p)] || "99"; });
      out[lower(field(s, "Package"))] = field(s, "Version");
    });
    return out;
  }

  // ---- the installs
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var stopped = new Set(); // tags the app cancelled
  // f(0..1) over `ms`; a cancelled tag ends it
  async function steps(ms, f, tag) {
    for (var i = 0; i <= 10; i++) {
      if (tag && stopped.delete(tag)) throw fail("cancelled", "cancelled: stopped");
      f(i / 10);
      await sleep(ms / 10);
    }
  }
  // the app's own modules: its catalog knows every package of the lab's sources
  var app = function (path) { return import(new URL(path, location.origin + "/").href); };
  var links = new Map(); // .deb URL -> "id=version", from the last simulations

  // apt-get -s: the words' plan, with what they need from the sources first. A dependency no source has counts as
  // there: the lab's few sources would refuse most tweaks.
  // ponytail: a removal leaves what needed the package; add apt's cascade if a screen needs it
  async function plan(words) {
    var catalog = (await app("catalog.js")).catalog, apt = await app("core/apt.js");
    var have = onDisk(), out = [], seen = new Set();
    async function add(id, version) {
      if (seen.has(lower(id))) return;
      seen.add(lower(id));
      var p = await catalog.package(id);
      if (!p || !p.key) throw fail("missing", "Unable to locate package " + id);
      var info = (await catalog.runInfo([{ id: id, version: version || p.stanza.version }]))[id] || {};
      for (var g of apt.parseRelations(info.preDepends).concat(apt.parseRelations(info.depends))) {
        if (g.some(function (r) { var v = have[lower(r.name)]; return seen.has(lower(r.name)) || (v && (!r.op || apt.satisfies(v, r.op, r.version))); })) continue;
        for (var r of g) {
          var d = await catalog.package(r.name);
          if (d && d.key && (!r.op || apt.satisfies(d.stanza.version, r.op, r.version))) { await add(r.name); break; }
        }
      }
      var to = version || p.stanza.version;
      if (info.debUrl) links.set(info.debUrl, id + "=" + to);
      out.push({ id: lower(id), from: have[lower(id)] || null, to: to, stanza: Object.assign({}, p.stanza, { version: to },
        info.depends ? { depends: info.depends } : {}) });
    }
    for (var w of words) {
      if (w[0] === "-") { if (have[lower(w.slice(1))]) out.push({ id: lower(w.slice(1)), from: have[lower(w.slice(1))], to: null }); }
      else await add(w.split("=")[0], w.split("=").slice(1).join("="));
    }
    return out;
  }
  function simulated(items) {
    var inst = items.filter(function (i) { return i.to; });
    return "Reading package lists...\nBuilding dependency tree...\nNOTE: This is only a simulation!\n" +
      items.map(function (i) {
        return i.to ? "Inst " + i.id + (i.from ? " [" + i.from + "]" : "") + " (" + i.to + " Lab:1.0/stable [iphoneos-arm64])\n" : "Remv " + i.id + " [" + i.from + "]\n";
      }).join("") + inst.map(function (i) { return "Conf " + i.id + " (" + i.to + " Lab:1.0/stable [iphoneos-arm64])\n"; }).join("");
  }
  var KEPT = ["package", "name", "version", "architecture", "section", "maintainer", "author", "installed-size", "depends", "provides",
    "tag", "icon", "homepage", "depiction", "sileodepiction", "description"];
  function statusOf(st) {
    return ["Status: install ok installed"].concat(KEPT.filter(function (k) { return typeof st[k] === "string" && st[k]; }).map(function (k) {
      return k[0].toUpperCase() + k.slice(1) + ": " + st[k].replace(/\n/g, "\n ");
    })).join("\n");
  }
  // dpkg's part, said as dpkg and apt say it
  async function apply(words, ev) {
    var items = await plan(words), text = "";
    var say = function (line) { text += line + "\n"; ev({ fd: "out", line: line }); };
    for (var i of items) {
      var st = function (pct, what) { ev({ fd: "status", line: "pmstatus:" + i.id + ":" + pct + ":" + what + " " + i.id }); };
      st(20, i.to ? "Preparing" : "Removing");
      say(i.to ? "Unpacking " + i.id + " (" + i.to + ")" + (i.from ? " over (" + i.from + ")" : "") + " ..." : "Removing " + i.id + " (" + i.from + ") ...");
      await sleep(500);
      if (i.to) { st(70, "Configuring"); say("Setting up " + i.id + " (" + i.to + ") ..."); await sleep(400); }
      phone.pkgs[i.id] = i.to ? statusOf(i.stanza) : null;
      save();
      st(100, i.to ? "Installed" : "Removed");
    }
    return text;
  }
  async function apt(f) { // f() -> stdout; what it can't find is apt's refusal
    try { return { code: 0, stdout: await f(), stderr: "" }; } catch (e) {
      if (e.code !== "missing") throw e;
      return { code: 100, stdout: "", stderr: "E: " + e.message + "\n" };
    }
  }
  var restart = function () { setTimeout(function () { location.reload(); }, 800); return { code: 0, stdout: "", stderr: "" }; };
  var fine = function () { return { code: 0, stdout: "", stderr: "" }; };
  var lines = function (f) { return { code: 0, stdout: Object.keys(phone.apps).map(function (id) { return f(id, phone.apps[id]).join("\t") + "\n"; }).join(""), stderr: "" }; };
  var helper = {
    update: fine, "update-source": fine, auto: fine, rollbacks: fine, uicache: fine, respring: restart, "userspace-reboot": restart,
    simulate: function (w) { return apt(async function () { return simulated(await plan(w)); }); },
    apply: function (w, ev) { return apt(function () { return apply(w, ev); }); },
    "app-versions": function () { return lines(function (id, a) { return [id, a.version, "", ""]; }); },
    "user-apps": function () { return lines(function (id, a) { return [id, a.name, a.version, "", "/var/containers/Bundle/Application/" + id, "0", "0"]; }); },
    "uninstall-app": async function (w, ev) {
      await steps(600, function (f) { ev({ fd: "status", line: "pmstatus:" + w[0] + ":" + Math.round(f * 100) + ":Removing" }); });
      delete phone.apps[w[0]];
      save();
      return fine();
    },
  };
  helper["apply-ask"] = helper.apply;

  // what an IPA is: its own Info.plist (the site's /api/ipainfo), else what the app's queue says of that link
  async function ipa(p) {
    var url = p.url || (phone.apps[p.record] || {}).url, old = phone.apps[p.record] || {}, info = {};
    var job = (await app("app-queue.js")).appQueue.list().find(function (j) { return url && j.url === url; }) || {};
    if (url) try { info = await (await realFetch("/api/ipainfo?" + new URLSearchParams({ url: url }))).json(); } catch (e) { /* the job's then */ }
    var id = info.bundleId || old.originalBundleId || String(job.id || "").replace(/~.*$/, "");
    if (!id) throw fail("bad_ipa", "bad_ipa: the lab couldn't read which app this IPA is");
    return { bundleId: p.bundleId || p.record || id, originalBundleId: id, name: p.name || job.name || old.name || id,
      version: info.version || (p.listed || {}).version || job.version || old.version || "1.0", url: url || null };
  }
  var YEAR = new Date(Date.now() + 365 * 864e5).toISOString();
  var signed = new Map(); // token -> what signing.prepare made
  function has(p) {
    return { installed: Object.fromEntries((p.bundleIds || []).map(function (b) { return [b, b in phone.apps]; })) };
  }
  function apps() { return { apps: Object.values(phone.apps), next: null, own: null }; }

  var handlers = {
    "apt.sources": function () { return jb ? L.apt.sources : []; },
    "apt.dpkgStatus": function () { return jb ? stanzas().join("\n\n") + "\n" : null; },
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
    "apps.isInstalled": has,
    "library.list": function () { return { identity: !jb, ipas: [] }; },
    "links.status": function () { return { available: false, apps: {} }; },
    "helper.run": function (p, ev) {
      var words = p.words || [], h = helper[words[0]];
      return h ? h(words.slice(1), ev) : { code: 64, stdout: "", stderr: (words[0] || "helper") + ": not run in the lab\n" };
    },
    // a tweak's .deb: the "file" is its link, which the simulation (or the queue, F131's full links) knows
    "share.debFetch": async function (p, ev) {
      if (!links.has(p.url)) {
        var jobs = (await app("queue.js")).installQueue.list().filter(function (j) { return j.op === "install"; });
        var info = await (await app("catalog.js")).catalog.runInfo(jobs);
        jobs.forEach(function (j) { if (info[j.id]?.debUrl) links.set(info[j.id].debUrl, j.version ? j.id + "=" + j.version : j.id); });
        if (!links.has(p.url)) throw fail("not_found", "not_found: not a package of the lab's sources");
      }
      await steps(1500, function (f) { ev({ progress: f }); }, p.tag);
      return { file: p.url };
    },
    "share.debCancel": function (p) { stopped.add(p.tag); return true; },
    "share.debSimulate": async function (p) {
      var r = await helper.simulate([links.get(p.file)]);
      return { ok: r.code === 0, code: r.code, stdout: r.stdout, output: r.stdout + r.stderr };
    },
    "share.debInstall": function (p, ev) { return helper.apply([links.get(p.file)], ev); },
    // the jailbreak build's IPA install
    "ipa.install": async function (p, ev) {
      stopped.delete("ipa");
      ev({ fd: "status", line: "dlstatus:ipa:0:Downloading" });
      var a = await ipa(p);
      var bar = function (kind, from, to, what) { return function (f) { ev({ fd: "status", line: kind + ":" + a.bundleId + ":" + Math.round(from + (to - from) * f) + ":" + what(f) }); }; };
      await steps(2000, bar("dlstatus", 0, 100, function () { return "Downloading"; }), "ipa");
      await steps(400, bar("pmstatus", 5, 30, function () { return "Unpacking"; }));
      await steps(1200, bar("pmstatus", 30, 99, function (f) { return "Installing " + Math.round(f * 100) + "%"; }));
      phone.apps[a.bundleId] = a;
      save();
      return { code: 0, stdout: "Installed " + a.bundleId + "\n", stderr: "", bundleId: a.bundleId };
    },
    "ipa.cancel": function () { stopped.add("ipa"); return true; },
  };
  // the sideload build signs: a made-up certificate, then iOS's install as if its prompt was accepted
  if (!jb) Object.assign(handlers, {
    "signing.status": function () {
      return { mode: "sideload", identity: { name: "Lab Certificate", team: "LABTEAM000", expires: YEAR,
        revocation: { status: "good", checked: new Date().toISOString() },
        profile: { name: "Lab Profile", team: "LABTEAM000", appId: "LABTEAM000.*", devices: 1, wildcard: true, expires: YEAR, kind: "Ad Hoc", free: false,
          push: null, device: { state: "in", count: 1, shared: false } } } };
    },
    "signing.prepare": async function (p, ev) {
      var a = await ipa(p), token = "lab-" + Date.now() + "-" + signed.size;
      await steps(2000, function (f) { ev({ phase: "downloading", progress: f }); }, p.tag);
      await steps(700, function (f) { ev({ phase: "signing", progress: f }); }, p.tag);
      signed.set(token, a);
      return { token: token, bundleId: a.bundleId, name: a.name, version: a.version, expires: YEAR };
    },
    "signing.open": function (p) {
      var a = signed.get(p.token);
      if (!a) throw fail("gone", "gone: that signed app is no longer here");
      return { bundleId: a.bundleId, name: a.name, version: a.version, expires: YEAR };
    },
    "signing.progress": async function (p, ev) {
      var a = Array.from(signed.values()).reverse().find(function (x) { return x.bundleId === p.bundleId; });
      if (!a) return { installed: false };
      await steps(1500, function (f) { ev({ phase: "installing", progress: f }); }, p.tag);
      phone.apps[a.bundleId] = Object.assign({}, a, { expires: YEAR, signedAt: new Date().toISOString() });
      save();
      return { installed: true };
    },
    // an install outside the app queue: the same steps in one call
    "signing.install": async function (p, ev) {
      var made = await handlers["signing.prepare"](p, ev);
      await handlers["signing.progress"]({ bundleId: made.bundleId, tag: p.tag }, ev);
      return made;
    },
    "signing.cancel": function (p) { if (p.tag) stopped.add(p.tag); return true; },
    "signing.installed": apps,
    "signing.isInstalled": has,
    "signing.forget": function (p) { delete phone.apps[p.bundleId]; save(); return apps(); },
  });

  window.ifizboxApp = true;
  window.ifizboxNative = {
    mode: L.mode,
    jailbreak: jb ? "rootless" : null,
    call: async function (method, params, onEvent) { var h = handlers[method]; return (h ? await h(params || {}, onEvent || function () {}) : null) ?? null; },
    emit: function () {},
    helper: function (words, onEvent) { return this.call("helper.run", { words: [].slice.call(words).map(String) }, onEvent); },
    dpkgStatus: function () { return this.call("apt.dpkgStatus"); },
    // both builds' phones, and what the app itself keeps (its records of installs would outlive the phone's)
    labReset: async function () {
      Object.keys(localStorage).forEach(function (k) { if (/^(lab\.phone|ifizbox)\./.test(k)) localStorage.removeItem(k); });
      // a delete waits for the page's open connections: the reload closes them
      (await indexedDB.databases()).forEach(function (d) { if (/^ifizbox/.test(d.name)) indexedDB.deleteDatabase(d.name); });
      location.reload();
    },
  };
})();
