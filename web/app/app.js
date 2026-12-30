// Entry point: the tab bar, one navigation stack per tab (nav/stack.js), push/pop slides and the edge swipe back.
//
// DOM: #screens holds a .tab-stack per tab, and each holds its stack's .page elements, root first. A page is a
// fixed frame (.page, moved by transforms) around its own scroller (.page-body), so switching tabs or popping
// keeps every screen's scroll position. The nav bar holds a matching .nav-stack of .nav-items per tab. Only the
// top page of the active tab is visible; the one below shows during a slide or swipe.
//
// Screens (screens/*.js) export `title`, `render(body, route, ctx, page)` (page: its nav item, nav/go.js pageHandle) and optionally `nav(route, ctx)` returning
// { title, back (the back button's label above it; else the title), style: "grouped" | "plain", left: { label, onClick }, right: { label, onClick } | [several] } and `init(ctx)`,
// run once at start (e.g. to set the tab's badge). ctx: { go, back, setBadge, showHUD }.
import "./applog-start.js"; // F601: first, so the app log sees everything after it
import { detectMode } from "./core/settings.js";
import { KEYS } from "./core/storagekeys.js";
import { TABS, BAR_TABS, createRouter, format, parent, mounted, parse, mountLink, lazyFor, LAZY_TABS, TAB_TITLES } from "./router.js";
import { load, loaded, mod, missing, loadAll, NotLoaded } from "./lazy.js";
import { grouped, placeholder } from "./nav/ui.js";
import { createStacks, swipeCommits, newestRoute } from "./nav/stack.js";
import { animate, setProgress, clear, DURATION, EASE, EASE_OUT } from "./nav/transition.js";
import { attachEdgeSwipe, attachPageSwipe, lockScroll, pageSwipeBlocked } from "./nav/swipe.js";
import { keepRow, ghostFor } from "./nav/selection.js";
import { createTabbar, tapTab, scrollToTop, isSliding } from "./nav/tabbar.js";
import { scrollerOf, clearTap } from "./nav/searchbar.js";
import { showHUD } from "./nav/hud.js";
import { showAlert } from "./nav/alert.js";
import { initScroller } from "./nav/scroller.js";
import { makeScrollToTop } from "./nav/statusbar.js";
import { pageOpened, pageShown } from "./nav/pagestate.js";
import { createHomeTop, homeRootOf, createReturnHome, userTouch, untilNotTyping } from "./nav/hometop.js";
import * as home from "./screens/home.js";
import * as settingsScreen from "./screens/settings.js";
import { pendingStep, askLeave, guardHooks, quietPairingCheck } from "./screens/installroute.js"; // F373: settings.js loads it at startup already
import { popupOpen, whenNoPopup } from "./nav/popups.js"; // F373
import { sourceFilter } from "./core/sources.js";
import { getBackend } from "./backend.js";
import { appSchemeFor, openOutside } from "./core/applinks.js";
import { launchURL } from "./launch.js";
import { isAddPath, parseAddLink, isAppPath, parseAppLink } from "./core/handoff.js";
import { lookForUpdates, appVersion } from "./essential-ui.js";
import { showReloadBar, showReloadFailure } from "./nav/reloadbar.js";
import { catalog } from "./catalog.js";
import { createUpgradeNotices } from "./settings.js";
import { createPrefsMirror } from "./settings.js";
import { keepRoute, ROUTE_KEY, routeFailure } from "./core/installroute.js"; // B218
import { nativeBridge } from "./native.js";
import { NAME } from "./brand.js";
import { takeInstallParam, askFromInstallLink, launchRefresh, setSharedAppSource, tryAppLink } from "./websign-gate.js";
import { notIphonePage } from "./core/platform.js";
import { showNotIphone } from "./screens/notiphone.js";
import { handoffRecent } from "./handoffclock.js";
import { navButtons, MOVED_CLASS } from "./nav/navbuttons.js";
import { holdButton } from "./nav/menu.js"; // F346
import { setNavigator, pageHandle, backFollowsTitle } from "./nav/go.js";
import { cancelDragTaps, reachedControl } from "./nav/tapguard.js"; // B466, B471
import { onUpdateAlert } from "./update-alert.js"; // B560

// F266: a Mac, PC or Android phone gets the Not-an-iPhone page first, and the app only starts once it's left (Look
// Around Anyway, or What Is …? onto the FAQ). Decided by user agent before anything is drawn, so an iPhone, an iPad
// and the native app go straight on and never see it.
const notIphone = notIphonePage(window);
if (notIphone) {
  document.getElementById("boot")?.remove();
  const route = await showNotIphone(notIphone);
  if (route) history.replaceState(null, "", location.pathname + location.search + route);
}

// F313: Home and Settings come with app.js; the other tabs' screens load after the first page is up, or at their
// routes (lazy.js, router.js lazyFor). screenOf throws lazy.js NotLoaded for one not in yet (drawPage draws it later);
// loadedScreen gives null instead.
const STATIC_SCREENS = { home, settings: settingsScreen };
const screenOf = (tab) => STATIC_SCREENS[tab] ?? mod(tab);
const loadedScreen = (tab) => STATIC_SCREENS[tab] ?? loaded(tab);
// A lazy tab's init(ctx) (Changes' badge, Installed's queue chrome) and Sources' context run once its module is in,
// before any of its pages is drawn.
const inited = new Set();
function initLoadedTabs() {
  for (const tab of LAZY_TABS) {
    const screen = !inited.has(tab) && loaded(tab);
    if (!screen) continue;
    inited.add(tab);
    screen.init?.(ctx);
    if (tab === "sources") screen.useContext?.(ctx); // B141: loads started outside a screen (the website's import) get the reload bar
  }
}
const loadTabs = (tabs = LAZY_TABS) => loadAll(tabs).then(() => initLoadedTabs());

const screensEl = document.getElementById("screens");
const navbarEl = document.getElementById("navbar");
const tabStacks = {};
const navStacks = {};
// F123: one stack per tab-bar tab; Settings' pages live on Home's (router.js settingsRoute).
for (const tab of BAR_TABS) {
  tabStacks[tab] = Object.assign(document.createElement("div"), { className: "tab-stack" });
  tabStacks[tab].dataset.tab = tab;
  screensEl.append(tabStacks[tab]);
  navStacks[tab] = Object.assign(document.createElement("div"), { className: "nav-stack" });
  navStacks[tab].dataset.tab = tab;
  navbarEl.append(navStacks[tab]);
}

// F65: the icon badge N5's daemon sets goes once the Changes tab shows no upgrades (jailbreak app only).
const upgradeNotices = createUpgradeNotices({ settings: settingsScreen.settings, current: () => router.current() }); // called only once the screens init, after router exists
const tabbar = createTabbar(document.getElementById("tabbar"), BAR_TABS, (t) => TAB_TITLES[t]);
const ctx = {
  go: (route) => router.go(route),
  back: () => goBack(),
  setBadge: (tab, n) => { tabbar.setBadge(tab, n); upgradeNotices.badge(tab, n); },
  // B310: Changes' count right after a queue run (screens/changes.js badgeAfterRun): the icon badge takes it at once,
  // 0 included on any tab (setBadge clears it only on the Changes tab), so nothing the run upgraded stays counted.
  badgeAfterRun: (tab, n) => { ctx.setBadge(tab, n); if (tab === "changes" && !(Number(n) > 0)) upgradeNotices.updated(); },
  showHUD,
  showAlert,
  // F150: Sources' refreshes drop the reload bar; its last two steps load the new package lists into the catalog
  // ("Loading Data") and build All Sources, the merged index Search reads, by asking for its sections ("Building
  // Searcher Cache"). A failure there shows where it is used (the source's Sections page, Search), not as the
  // refresh's error.
  reloadBar: showReloadBar,
  loadData: () => catalog.ensure().catch(() => {}),
  buildCache: () => catalog.sections().catch(() => {}),
};
catalog.onLoadFailed((bad) => showReloadFailure(bad)); // F456: a repo that didn't load or parse, in the reload bar

const stacks = createStacks({ tabs: BAR_TABS, create: makePage });

function button(spec, cls) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.textContent = spec.label;
  if (spec.ref) spec.ref(b); // F147: the screen keeps the button to change its label later (Installed's Wish List count); F478: before onClick, so a Cancel listener it adds runs first
  if (spec.onClick) b.addEventListener("click", spec.onClick);
  if (spec.onPress) b.addEventListener("pointerdown", spec.onPress); // touch-down (Sources' Add: Type before the Paste bubble)
  if (spec.onHold) holdButton(b, spec.onHold); // a package page's Install held: queued quietly (F392)
  return b;
}

// Called by stacks.sync while it builds a stack, root first: the parent is already the stack's last entry.
function makePage(tab, path) {
  const route = mounted({ tab, path }); // another tab's page opened here (router.js mounted): that screen draws it
  pageOpened(route); // B43: a page built here starts on its default segment, filter or pane (nav/pagestate.js)
  const below = stacks.stack(tab).at(-1);

  const page = document.createElement("section");
  page.className = "page";
  const body = document.createElement("div");
  const shade = document.createElement("div");
  shade.className = "page-shade";
  page.append(body, shade);
  tabStacks[tab].append(page);

  const item = document.createElement("div");
  item.className = "nav-item";
  navStacks[tab].append(item);

  // back: the label pages above it show; handle: the page's own nav item for its screen (nav/go.js pageHandle)
  const entry = { el: page, body, shade, item, title: "", back: "", handle: pageHandle(item, body) };
  backFollowsTitle(entry); // a name the screen learns later is also the back label above (nav/go.js)
  drawPage(entry, route, below);
  return entry;
}

// The page's nav bar and body, from its screen. F313: a screen or part not loaded yet (lazy.js NotLoaded: a route
// router.js lazyFor doesn't list, or a load that failed) leaves the loading placeholder under its tab's title, and
// draws the page again once the module is in.
function drawPage(entry, route, below) {
  try {
    const screen = screenOf(route.tab);
    const info = (screen.nav && screen.nav(route, ctx)) || {};
    const title = info.title ?? screen.title;
    entry.title = title;
    entry.back = info.back ?? title;
    entry.body.className = "page-body " + (info.style === "plain" ? "plain" : "grouped");
    entry.body.replaceChildren();
    entry.item.replaceChildren(...navParts(info, below, title));
    screen.render(entry.body, route, ctx, entry.handle);
  } catch (e) {
    if (!(e instanceof NotLoaded)) throw e;
    entry.title ||= TAB_TITLES[route.tab];
    entry.back ||= entry.title;
    entry.body.className = "page-body grouped";
    entry.body.replaceChildren(placeholder());
    entry.item.replaceChildren(...navParts({ title: entry.title }, below, entry.title));
    load(e.module).then(() => {
      initLoadedTabs();
      if (!entry.el.isConnected) return;
      drawPage(entry, route, below);
      if (stacks.top()?.page === entry) document.title = entry.title === NAME ? NAME : `${entry.title} · ${NAME}`;
    }, () => {
      // The browser keeps a failed module fetch for the rest of the session: only a reload tries again.
      if (entry.el.isConnected) entry.body.replaceChildren(grouped([{ footer: `This page didn't load. Check the connection, then reload ${NAME}.` }]));
    });
  }
}

function navParts(info, below, title) {
  const left = document.createElement("div");
  left.className = "nav-left";
  const bar = navButtons(info, !!below); // B176: a pushed root keeps its Refresh, on the right (nav/navbuttons.js)
  if (bar.back) {
    const back = button({ label: below.page.back, onClick: () => goBack() }, "bar-button back");
    back.setAttribute("aria-label", "Back to " + below.page.back);
    below.page.backButton = back; // the newest page above's: a later title of below's renames it (nav/go.js backFollowsTitle)
    left.append(back);
  } else if (bar.left) left.append(button(bar.left, "bar-button"));
  const h1 = document.createElement("h1");
  h1.className = "nav-title";
  h1.textContent = title;
  if (info.titleView) { h1.classList.add("nav-title-view"); h1.replaceChildren(info.titleView); } // a control in the title's place (F127)
  const right = document.createElement("div");
  right.className = "nav-right";
  // `right` may be one button or several side by side (Sources: Add and Manage).
  for (const b of bar.right) right.append(button(b, b.moved ? "bar-button " + MOVED_CLASS : "bar-button"));
  return [left, h1, right];
}

// withSelect (F163): a pop, so the row that opened `top` (below.selected, nav/selection.js) fades with it. Its
// copy may be laid again here (the list re-rendered while hidden): that is the one layout a pop's start costs.
const pairOf = (top, below, withSelect = false) => ({
  top: { page: top.page.el, shade: top.page.shade, item: top.page.item },
  below: { page: below.page.el, shade: below.page.shade, item: below.page.item,
    select: withSelect ? ghostFor(below.selected, below.page.el) : null },
});

// F163: the row tapped to push a page stays blue on the page below until that page comes back. lastPress is the
// last row a finger went down on (the press handler below); a push that follows it within PRESS_MS opened it.
const PRESS_MS = 1500;
let lastPress = null; // { el, at }
function keepSelected(entry) {
  const press = lastPress;
  lastPress = null;
  if (!press || performance.now() - press.at > PRESS_MS || !press.el.matches(".cell-inner")) return;
  if (!press.el.isConnected || !entry.page.el.contains(press.el)) return;
  unselect(entry);
  entry.selected = keepRow(press.el);
}
function unselect(entry) {
  if (!entry?.selected) return;
  entry.selected.mark?.remove();
  entry.selected = null;
}

function setTop(entry, on) {
  entry.page.el.classList.toggle("is-top", on);
  entry.page.item.classList.toggle("is-top", on);
}
// block: no taps while a slide runs. Not during the swipe: the finger's own pointer stream must keep coming.
function setMoving(pair, on, block = on) {
  for (const who of ["top", "below"]) {
    pair[who].page.classList.toggle("is-moving", on);
    pair[who].item.classList.toggle("is-moving", on);
  }
  document.documentElement.classList.toggle("nav-moving", block);
}
// Popped pages are already hidden; taking them out of the DOM costs a layout, so it waits until the screen is
// still (the next idle moment, at most 500 ms) instead of landing on the slide's last frame.
const idle = window.requestIdleCallback || ((f) => setTimeout(f, 50));
function drop(entries) {
  if (!entries.length) return;
  for (const e of entries) setTop(e, false);
  idle(() => { for (const e of entries) { e.page.el.remove(); e.page.item.remove(); } }, { timeout: 500 });
}

let running = null;      // the slide in progress: { finish() }
let swipedBack = false;  // the swipe already slid the pop; the route change that follows only cleans up

function slide(top, below, p0, p1, cleanup, { withSelect = false, ...opts } = {}) {
  const pair = pairOf(top, below, withSelect);
  setMoving(pair, true);
  setProgress(pair, p0);
  // B382: the shell's glass buttons go along (nav/glass.js slideGlass, loaded only in the app)
  document.dispatchEvent(new CustomEvent("ifizbox:slide", { detail: { item: (p1 ? top : below).page.item, ms: opts.duration ?? DURATION * Math.abs(p1 - p0), easing: opts.easing ?? EASE } }));
  running = animate(pair, p0, p1, {
    ...opts,
    onEnd() {
      running = null;
      setMoving(pair, false);
      clear(pair);
      cleanup();
    },
  });
}

// F313: a route whose pages draw with modules not loaded yet (router.js lazyFor) shows once they're in, so a push
// still slides in drawn; a newer route meanwhile wins. A failed load shows it anyway (drawPage draws what it can).
let firstShown = false;
const onRoute = newestRoute({ need: (route) => missing(lazyFor(route)), load: loadAll, loaded: initLoadedTabs,
  show: (route) => showRoute(route) });

const router = createRouter({ win: window, onRoute });
// Screens' go()/back() (nav/go.js): the router's go and the nav bar's Back.
setNavigator({ go: (hash) => router.go(parse(hash)), back: () => goBack(),
  goOver: (hash) => { const below = stacks.below(); router.goOver(parse(hash), below ? { tab: below.tab, path: below.path } : parent(router.current())); } });

function showRoute(route) {
  initLoadedTabs(); // a tab a press or the background load brought in starts before its pages draw
  { // (the body router.onRoute had before F313, kept as it was)
    if (running) running.finish();
    const over = router.wentOver();
    const r = stacks.sync(route, { linked: router.linked(), over });
    const all = stacks.stack(r.tab);
    // B148: a kept page on top again (Back, a tab switch) refreshes its state-made details in place; one just built is
    // fresh. A swipe already did it when it began.
    if (r.to && r.kind !== "none" && !r.added.includes(r.to) && r.to !== shownBySwipe) showAgain(r.to);
    shownBySwipe = null;
    if (r.kind === "tab") {
      for (const t of BAR_TABS) {
        tabStacks[t].classList.toggle("is-active", t === r.tab);
        navStacks[t].classList.toggle("is-active", t === r.tab);
      }
      tabbar.select(r.tab);
    }
    if (r.kind === "push" && r.from) {
      setTop(r.to, true);
      keepSelected(r.from);
      slide(r.to, r.from, 0, 1, () => setTop(r.from, false));
    } else if (r.kind === "replace" && over) { // B841: slides in as a push; the page it covers then goes
      setTop(r.to, true);
      slide(r.to, r.removed[0], 0, 1, () => drop(r.removed));
    } else if (r.kind === "pop" && !swipedBack && !(webBack && !ownBack)) {
      const [old, ...deeper] = r.removed;
      drop(deeper);
      setTop(r.to, true);
      slide(old, r.to, 1, 0, () => { drop([old]); unselect(r.to); }, { withSelect: true });
    } else {
      drop(r.removed);
      unselect(r.to); // back on top without a slide (a swipe already faded it, a web back, a tab): no blue left
      for (const e of all) setTop(e, e === r.to);
    }
    swipedBack = false;
    ownBack = false;
    updateEdge();
    document.title = r.to.page.title === NAME ? NAME : `${r.to.page.title} · ${NAME}`;
  }
  // The loading screen goes once the first page is drawn: at start, or once a deep link's modules are in.
  if (!firstShown) { firstShown = true; document.getElementById("boot")?.remove(); }
}

// Back: history.back() when the parent is right behind us in history (we pushed here), so the browser's back and
// forward stay in step; on a deep link there is nothing behind, so replace the route with the parent instead.
// Outside the native app, iOS has its own edge swipe back: Safari's in a tab, and the system's in an iOS 26 home-screen
// web app. Both walk the browser history with their own animation. Ours on top made one swipe go back twice (theirs,
// then ours finishing and calling history.back() again), landing somewhere else. So on the web our edge strip stays
// off and a pop we didn't start isn't animated; we just show the page history lands on. The native app's WKWebView
// has no such gesture (N1 turns it off), so it keeps ours.
const webBack = !(globalThis.ifizboxApp || nativeBridge());
let ownBack = false; // the pop under way came from our back button or our swipe

function goBack() {
  ownBack = true;
  const top = stacks.top();
  const below = stacks.below();
  const up = below ? { tab: below.tab, path: below.path } : top && parent({ tab: top.tab, path: top.path });
  if (!up) return;
  if (top.pushed) history.back();
  else router.replace(up);
}

// The swipe starts on a thin strip along the left edge that takes touches for itself (touch-action: none), so the
// browser never turns the drag into its own back gesture or a scroll and cancels our pointer stream. It is only
// there while there is something to go back to.
const edgeEl = document.createElement("div");
edgeEl.className = "edge-swipe";
screensEl.append(edgeEl);
function updateEdge() {
  // pointer-events, not display: switching it costs no layout.
  edgeEl.classList.toggle("off", webBack || stacks.stack(stacks.activeTab()).length < 2);
}

// B148 (nav/pagestate.js pageShown): an existing page shown again refreshes what it read from state.
let shownBySwipe = null; // the page a swipe already refreshed as it began to reveal it
function showAgain(entry) {
  pageShown(mounted({ tab: entry.tab, path: entry.path }), entry.page.body).catch(() => {});
}

let gesture = null; // the edge or page swipe in progress: { pair, top, below, width, unlock }
const backSwipe = {
  canStart: () => !webBack && !running && !gesture && stacks.stack(stacks.activeTab()).length > 1,
  begin() {
    const all = stacks.stack(stacks.activeTab());
    const [top, below] = [all.at(-1), all.at(-2)];
    gesture = { pair: pairOf(top, below, true), top, below, width: screensEl.clientWidth, unlock: null };
    gesture.unlock = lockScroll([top.page.el, below.page.el]); // B387: after the layout read above
    setMoving(gesture.pair, true, false);
    setProgress(gesture.pair, 1); // B346: .is-moving shows the page below's nav item; pinned at rest until the finger moves
    if (shownBySwipe !== below) { shownBySwipe = below; showAgain(below); } // B148: right as it is revealed
    return gesture.width;
  },
  move(dx) {
    if (gesture) setProgress(gesture.pair, 1 - Math.min(1, dx / gesture.width));
  },
  end(dx, vx) {
    const { top, below, width, pair, unlock } = gesture;
    gesture = null;
    const p = 1 - Math.min(1, dx / width);
    const commit = swipeCommits(dx, vx, width);
    setMoving(pair, false);
    // Keep the slide's speed close to the finger's: a fast flick finishes fast.
    const rest = commit ? p : 1 - p;
    const speed = Math.abs(vx) * DURATION / width; // full slides per DURATION at the finger's speed
    const duration = Math.max(120, Math.min(DURATION, rest * DURATION / Math.max(1, speed)));
    slide(top, below, p, commit ? 0 : 1, () => {
      unlock(); // once at rest: no layout during the slide
      document.dispatchEvent(new CustomEvent("ifizbox:scrollfree")); // the shell's tab bar follows the page's scroller again (nav/glass.js)
      if (!commit) { shownBySwipe = null; return; } // B148: a later Back to it refreshes again
      swipedBack = true;
      unselect(below); // faded out with the swipe
      setTop(below, true);
      setTop(top, false); // hidden until the route change drops it
      goBack();
    }, { duration, easing: EASE_OUT, withSelect: true });
  },
};
attachEdgeSwipe(edgeEl, backSwipe);
// F373: the same pop from a rightward drag anywhere on the page, as iOS 26 (nav/swipe.js attachPageSwipe). Off on the
// web with the edge strip (webBack, in canStart). While the pairing page has a step running it asks "Stop Setting
// Up?" first and Leave goes Back, as the edge strip does (screens/installroute.js guardSwipe).
// The row a drag started on lets go of its blue, as UIKit cancels a cell's highlight when the pop begins.
const dropPress = () => { if (pressed) { pressed.classList.remove("is-pressed"); pressed = null; lastPress = null; } };
attachPageSwipe(screensEl, {
  ...backSwipe,
  begin() {
    dropPress();
    return backSwipe.begin();
  },
  blocked: (target) => !!pageSwipeBlocked(target, screensEl) || popupOpen(),
  held: () => !!pendingStep(),
  onHeld: () => { askLeave(guardHooks.alert).then((go) => { if (go) goBack(); }); },
});

// Tab taps go through selectTab so each tab keeps its place; the href is there for no-JS fallbacks and a11y.
for (const tab of BAR_TABS) tabbar.items[tab].href = format({ tab });
// The website before iFizBox is installed (websign-gate.js browsingLocked): only Home in the tab bar (Settings is on
// Home's stack since F123, so it stays reachable); the others are dimmed with a lock, and a tap asks Install iFizBox
// First (user 2026-11-18). Ignore unlocks them all.
const OPEN_TABS = new Set(["home"]);
let gate = null;
const lockTabs = async () => {
  gate ??= await import("./websign-gate.js");
  const locked = gate.browsingLocked({ mode: detectMode() });
  for (const t of BAR_TABS) tabbar.items[t].classList.toggle("tab-locked", locked && !OPEN_TABS.has(t));
};
if (!(globalThis.ifizboxApp || nativeBridge())) { lockTabs(); addEventListener("ifizbox:browse-lock", lockTabs); }

document.getElementById("tabbar").addEventListener("click", (e) => {
  const a = e.target.closest("a.tab");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (a.classList.contains("tab-locked")) {
    import("./screens/home.js").then((h) => gate.askToBrowse({ install: () => h.installiFizBox() })).catch(() => {});
    return;
  }
  // A second tap at the root scrolls the page to the top (F148), then runs the screen's reselect() (Search focuses
  // its field), in this handler (F36).
  const tab = a.dataset.tab;
  homeTop.tabTapped(tab); // F211: Home shows at its top when its tab is tapped from elsewhere (nav/hometop.js)
  // Back to the root of the tab you are on is our own pop, so it slides like Back (not a jump).
  tapTab(tab, router.current(), { selectTab: (t) => { ownBack = true; router.selectTab(t); }, reselect: loadedScreen(tab)?.reselect,
    // C10: a page with the pinned search bar scrolls its results (nav/searchbar.js), not its body.
    scrollTop: () => scrollToTop(scrollerOf(stacks.top()?.page.body)), sliding: () => isSliding(scrollerOf(stacks.top()?.page.body)) });
});

// Pressed look while a finger is down, like Cydia's: .is-pressed on the bar button or row under it, off when the
// finger lifts, leaves, or the touch turns into a scroll (pointercancel). :active alone is unreliable on iOS.
// A tab bar item (a.tab) wears its selected look while held, as UIKit's (B465: it had no held look at all).
const PRESSABLE = ".bar-button, a.cell-inner, button.cell-inner, .alert-button, .del-confirm, a.browse-hero, .review-button, .review-report, .review-delete-own, .review-tap-remove, .action-button, a.tab";
let pressed = null, pressedAt = 0;
// B466: a drag is never a tap. A touch that moves past 10 px, scrolls its list or goes down on a still-gliding list
// lets go of its row at once and its click never reaches a handler (nav/tapguard.js cancelDragTaps).
const dragTaps = cancelDragTaps(document, { onDrag: () => dropPress() });
// A quick tap still shows the held look for a moment, as UIKit does: otherwise a button that opens something (Browse's
// file picker) never visibly goes down.
const unpress = () => {
  const el = pressed;
  if (!el) return;
  pressed = null;
  setTimeout(() => { if (pressed !== el) el.classList.remove("is-pressed"); }, Math.max(0, 140 - (performance.now() - pressedAt)));
};
// B471: a touch beside a control (a tile's edge, the nav bar around About) opens it, as iOS's WebKit picks the nearest
// one within reach (nav/tapguard.js reachedControl): that touch marks it too, and keeps it while it stays in reach.
const pressedBy = (e) => e.target.closest?.(PRESSABLE) ?? (e.pointerType === "mouse" ? null : reachedControl(document, e.clientX, e.clientY, PRESSABLE));
document.addEventListener("pointerdown", (e) => {
  unpress();
  if (!e.isPrimary) return; // one finger's button at a time, as UIKit does
  const el = pressedBy(e);
  lastPress = null;
  // A new press clears any other still showing (a quick tap's lingering 140 ms included): one held look at a time.
  for (const other of document.querySelectorAll(".is-pressed")) if (other !== el && !other.classList.contains("sel-ghost")) other.classList.remove("is-pressed");
  // While a row shows its Delete (a swipe), a tap on a row only puts the Delete away: no blue, as Cydia.
  const delShown = el?.closest("ul")?.querySelector(":scope > .armed") && !el.matches(".del-confirm");
  if (el && !el.disabled && !delShown && !dragTaps.dragging()) { pressed = el; pressedAt = performance.now(); el.classList.add("is-pressed"); lastPress = { el, at: pressedAt }; }
}, { passive: true });
for (const type of ["pointerup", "pointercancel", "pointerleave"]) document.addEventListener(type, unpress, { passive: true });
document.addEventListener("pointermove", (e) => {
  if (pressed && !pressed.contains(document.elementFromPoint(e.clientX, e.clientY)) && (e.pointerType === "mouse" || reachedControl(document, e.clientX, e.clientY, PRESSABLE) !== pressed)) unpress();
}, { passive: true });
// A held row lets go the moment its list scrolls (UIKit cancels the cell's highlight when the pan starts); iOS's
// pointercancel alone can come late or not at all after a long hold.
document.addEventListener("scroll", () => { if (pressed) { pressed.classList.remove("is-pressed"); pressed = null; lastPress = null; } }, { capture: true, passive: true });
document.addEventListener("click", clearTap, true); // the search fields' clear button
// iOS only applies :active to elements when a touch listener exists somewhere on the page.
document.addEventListener("touchstart", () => {}, { passive: true });

import("./nav/noselect.js").then((m) => m.installNoSelect()); // B631: loaded after startup, outside the module budget
initScroller(document.getElementById("screens"));
import("./nav/respin.js").then((m) => m.respinOnReturn(), () => {}); // B397: loaded on its own, it only matters on a return
// The other tabs' init runs once their screens load (initLoadedTabs: after the first page, below).
for (const tab of TABS) if (STATIC_SCREENS[tab]?.init) STATIC_SCREENS[tab].init(ctx);
// N4: the install queue (jailbreak build: the backend has one): Confirm opens when a package is queued. F313: queue.js
// and ipa-install.js load after the first page.
const afterFirstPage = [];
if (typeof getBackend().queue === "function") afterFirstPage.push(() => load("queue").then((q) => q.initQueue(ctx)));
afterFirstPage.push(() => load("ipaInstall").then((m) => m.initIpaLinks())); // F67: a tapped .ipa link offers Install IPA (jailbreak build only)
// Home Screen launches open on Home (F32, launch.js); a return from the background runs none of this.
const startAt = launchURL(window);
if (startAt) history.replaceState(null, "", startAt);
// F184: ifizbox.com/?install (a site's Add to iFizBox button, when the app isn't installed) opens Home without the
// param, then asks Install iFizBox First, Not Now / Install iFizBox (F217: not the browse gate; below, once the
// router started). Website only.
const installLink = takeInstallParam(window, { mode: detectMode() });
// F8: a /add?url=… link (core/handoff.js) opens the Sources tab at its root with Add Source's alert filled in, as the
// app's own source links do (B306, incoming.js addFromLink); once added, the new source loads in that list with the
// tab's own ctx (fromLink, below).
const addFrom = isAddPath(location.pathname) ? parseAddLink(location.search) : null;
if (isAddPath(location.pathname)) {
  history.replaceState(null, "", location.pathname.replace(/add\/?$/, "") + format({ tab: "sources" }));
  tryAppLink({ addFrom, mode: detectMode(), win: window }); // F595: iFizBox opens on Add Source, if it is there
}
// F451: /app?id=<id> (Share iFizBox link on an app's page) opens that app's page, Search's package:<id>.
// F469: with &source= it starts on Search and the page opens once that source is there (app-link.js, below).
const appFrom = isAppPath(location.pathname) ? parseAppLink(location.search) : null;
if (isAppPath(location.pathname)) {
  setSharedAppSource(appFrom?.source, appFrom?.id); // F493: Install in iFizBox sends the source along
  const at = appFrom ? format({ tab: "search", path: appFrom.source ? [] : [`package:${appFrom.id}`] }) : "";
  history.replaceState(null, "", location.pathname.replace(/app\/?$/, "") + at);
  tryAppLink({ appFrom, mode: detectMode(), win: window }); // F497: iFizBox opens on the app, if it is there
}
// The Home Screen web app opens outside links in a sheet over itself, address bar on top. x-safari-https://… makes
// iOS hand them to Safari instead, and from there to their own apps (Discord, GitHub). The app's shell sends them
// out natively already (LinkOut); a Safari tab opens them as usual.
const standalone = !nativeBridge() && (navigator.standalone || matchMedia?.("(display-mode: standalone)").matches);
if (standalone) {
  const outside = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && x.origin !== location.origin ? x.href : null; } catch { return null; } };
  // A site with its own app's scheme (core/applinks.js: X, YouTube) opens that app; Safari only if it didn't come up.
  const viaSafari = (href) => openOutside(href, { go: (u) => { location.href = u; } });
  const open = window.open.bind(window);
  window.open = (u, ...rest) => { const href = outside(u); if (href) { viaSafari(href); return null; } return open(u, ...rest); };
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    const href = a && outside(a.getAttribute("href"));
    if (href && (a.target === "_blank" || a.rel.includes("noopener"))) { e.preventDefault(); viaSafari(href); }
  }, true);
}
// The app's shell: LinkOut asks iOS for the universal link, which only reaches the app signed by its own team. A
// re-signed sideload (Unbound for Discord, though it drops the invite, so Discord stays https) still claims the scheme, so try that first; else the https link as before.
if (nativeBridge()) {
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.("a[href]");
    const app = a && a.target === "_blank" && appSchemeFor(a.href);
    if (!app) return;
    e.preventDefault();
    const out = (url) => nativeBridge().call("app.openURL", { url }).then((r) => r?.opened === true, () => false);
    out(app).then((ok) => ok || out(a.href));
  }, true);
}
router.start();
askFromInstallLink(installLink, { install: () => home.installiFizBox() }).catch(() => {});
// F93 (as before F89): first launch of a iFizBox installed from the website: its signed copy carries the website's
// sources and settings as web/transfer.link (signed in the browser, websign-job.js); import them once, no question
// (B794: the one import that doesn't ask; a tapped ifizbox://import link does).
// Only on the very first launch (user 2026-11-17: the website is rarely used after that).
if (nativeBridge()) {
  let done = null;
  try { done = localStorage.getItem(KEYS.transferDone); } catch { /* private */ }
  if (!done) fetch("transfer.link", { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).then(async (link) => {
    link = link?.trim();
    if (!link || !link.startsWith("ifizbox://import?")) return;
    try { localStorage.setItem(KEYS.transferDone, "1"); } catch { /* imports again next launch */ }
    const { handleIncoming } = await import("./incoming.js");
    await handleIncoming(link, { ask: false });
  }).catch(() => {});
}
upgradeNotices.start();
createPrefsMirror({ settings: settingsScreen.settings }).start(); // F70: N7's settings to the daemon
keepRoute({ settings: settingsScreen.settings, native: nativeBridge() }); // B218: Install Apps With kept in the Keychain (sideload)
if (addFrom) requestAnimationFrame(() => load("manage").then((m) => m.addSource({ showHUD: ctx.showHUD, fromLink: true }, addFrom)).catch(() => {}));
const openAppLink = (link) => import("./app-link.js").then((m) => m.openSharedApp(link, {
  backend: getBackend(),
  ctx,
  add: (url) => load("manage").then((s) => s.addSource({ showHUD: ctx.showHUD, fromLink: true }, { url })),
  sourcesScreen: () => loadTabs(["sources"]).then(() => loaded("sources")),
  has: (id) => catalog.ensure().then(() => catalog.package(id, "*")).then(Boolean),
  go: ctx.go,
  // F495: the adder is for a link-only page's Install, with Add Source's alert and warnings (set before any preview
  // exists, so Install never finds it missing). Other previews ask and add once installed (shared-app-preview.js).
  read: (link) => import("./shared-app-preview.js").then((p) => {
    p.setPreviewAdder((url) => load("manage").then((s) => s.addSource({ showHUD: ctx.showHUD, fromLink: true }, { url })));
    return p.readPreviewApp(link, { text: (u) => getBackend().text(u) });
  }),
  // B680a: the website only: a source it can't read still opens the page, from the link's name and icon.
  fallback: detectMode() === "site" ? (link) => Promise.all([import("./shared-app-preview.js"), import("./core/applookup.js")]).then(([p, a]) =>
    p.linkPreviewApp(link, { lookup: (id) => a.lookupApp(id, { get: (b, c) => fetch(a.workerLookupUrl(b, c)).then((r) => (r.ok ? r.text() : null)) }) })) : null,
})).catch(() => {});
globalThis.ifizboxOpenAppLink = openAppLink; // F492: incoming.js, for ifizbox://app?id=…&source=… (a universal link in the app)
if (appFrom?.source) requestAnimationFrame(() => openAppLink(appFrom));

// Refresh Sources on Launch (Settings): in the background, no HUD; the Sources tab shows the result when it next loads.
// Refresh on Launch: in the background, with the Sources tab's spinning red badge (screens/sources.js).
// The website instead refreshes each launch once browsing is unlocked (F250), whatever the setting says: one path each
// (websign-gate.js launchRefresh).
const refreshSetting = () => settingsScreen.settings.isShown("refreshOnLaunch") && settingsScreen.settings.get("refreshOnLaunch");
// F313: Sources' screen loads for it (its context, B141, set by initLoadedTabs first).
const refreshAtOpen = () => launchRefresh({ mode: detectMode(), settingOn: refreshSetting,
  background: () => loadTabs(["sources"]).then(() => loaded("sources").refreshInBackground?.(ctx)).catch(() => {}) });
refreshAtOpen();
// B399: an update alert was tapped (Notifications.swift): what it told of is newer than the last refresh, whatever the
// setting says. A refresh already running (the launch's) is the one.
// B560: marked as refreshing at once, so Changes (drawn by the same tap) waits for it (update-alert.js).
addEventListener("ifizbox:update-alert", () => onUpdateAlert({
  refresh: () => loadTabs(["sources"]).then(() => loaded("sources").refreshInBackground?.(ctx)) }));

// F313: once the first page is up, the other tabs (their init: Changes' badge), queue.js and ipa-install.js's
// listeners, then every other lazily loaded module, in the background, so a later tap never waits for one. After a
// frame, or half a second when no frame comes (a launch in the background).
{
  let started = false;
  const rest = () => {
    if (started) return;
    started = true;
    loadTabs().catch(() => {}).then(() => {
      for (const f of afterFirstPage) f().catch(() => {});
      return loadAll();
    }).catch(() => {});
  };
  requestAnimationFrame(() => setTimeout(rest, 0));
  setTimeout(rest, 500);
}
// F313: a press on a link starts loading what its route draws with, ahead of the click (router.js lazyFor).
document.addEventListener("pointerdown", (e) => {
  const a = e.target.closest?.("a[href^='#/']");
  if (!a) return;
  const to = parse(a.getAttribute("href"));
  const need = missing(lazyFor(mountLink(router.current(), to) ?? to));
  if (need.length) loadAll(need).catch(() => {});
}, { passive: true, capture: true });

// Back from the background after Settings' Return to Home After (2 minutes unless changed; Never: 0) counts as a
// fresh open (user 2026-11-18): Home's root, and the launch refresh again. iOS rarely cold-launches the app or a
// Home Screen web app, so without this it opens wherever it was left.
// Never while something is up (user 2026-11-18): an alert, action sheet, HUD, share sheet or any sheet (Confirm,
// the install console and progress page, signing), so a popup or an install in progress is where the user left it.
const OVERLAYS = ".alert-scrim, .action-scrim, .hud-scrim, .share-scrim, .sheet, .filter-drop, .menu";
// B406: never once the user touched anything since the return (nav/hometop.js): then only the refresh runs.
{
  const returnHome = createReturnHome({
    afterMs: () => Number(settingsScreen.settings.get("returnHome")) * 60 * 1000,
    touched: userTouch.touched,
    // B174: nor when another app brought iFizBox forward with a file or link (an .ipa from Files): its page wins.
    blocked: () => Boolean(document.querySelector(OVERLAYS)) || handoffRecent(),
    goHome: () => {
      router.goNow({ tab: "home", path: [] });
      running?.finish(); // no pop slide: it would take the first tap
      // Home's root at its top, not where it was scrolled (user 2026-11-18).
      const b = stacks.top()?.page.body;
      if (b) b.scrollTop = 0;
    },
    refresh: () => refreshAtOpen(),
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") returnHome.hidden();
    else returnHome.visible();
  });
}

// F211: the app opening on Home (launch, back from the background at any time, a Home Screen web app out of the
// back/forward cache) shows Home at its top; the tab bar's click handler calls tabTapped (nav/hometop.js).
const homeTop = createHomeTop({ homeRoot: homeRootOf(stacks), current: () => router.current(),
  overlayUp: () => !!document.querySelector(OVERLAYS), touched: userTouch.touched });
homeTop.opened();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") homeTop.opened(); });
addEventListener("pageshow", (e) => { if (e.persisted) homeTop.opened(); });

// F75: ifizbox:// links from the website (Send Settings, Home's Open in iFizBox App) and elsewhere (incoming.js).
// ifizbox://install (F89) is no longer sent by the website since F92/F95: only for links already out there.
// B474: a computer install's Free Apple ID record, so Signing keeps the group with Refresh Profile; F460b: a sealed
// one asks to finish setup, after a link that launched the app (its key) was taken. The module loads only with a file.
if (nativeBridge()) {
  import("./incoming.js").then((m) => m.startIncoming()).catch(() => {}).then(async () => {
    const r = await fetch("free-id.json", { cache: "no-store" });
    if (!r.ok) return;
    const m = await import("./screens/free-apple-id.js");
    await m.freeIdAtLaunch({ native: nativeBridge(), sideload: detectMode() === "sideload",
      fetcher: async () => r.clone() });
  }).catch(() => {});
}

// F345a, C70: the app's app.info decides whether this phone offers the iOS 26 style (theme-boot.js guessed for first paint)
import("./native-controls.js").then((m) => m.initNativeControls()).catch(() => {});

// The Home Screen icon's long-press Upgrade All (native Shortcut.perform): Changes, every upgrade queued, Confirm.
// F167: the native shell calls this on a status bar tap (App.swift scrollViewShouldScrollToTop).
globalThis.ifizboxScrollToTop = makeScrollToTop(document, () => stacks.top()?.page.body);

globalThis.ifizboxShortcut = async (type) => {
  if (type !== "upgrade") return;
  location.hash = "#/changes";
  (await import("./screens/changes.js")).upgradeEverything().catch(() => {});
};
if (globalThis.ifizboxPendingShortcut) { globalThis.ifizboxShortcut(globalThis.ifizboxPendingShortcut); globalThis.ifizboxPendingShortcut = null; }

if (nativeBridge()) {
  // F183: every launch, Home's Reload and every return check iFizBox's own source and GitHub's latest release, with
  // no wait between checks and never a popup: a newer iFizBox is a row in Changes and its badge (essential-ui.js).
  const lookForSelf = () => lookForUpdates().catch(() => {});
  setTimeout(lookForSelf, 2000);
  // F291: the jailbreak build offers a listed security patch for this iOS at launch (Install Patch / Later), like
  // Cydia's Essential upgrade; once dpkg's status is in (screens/safety.js lookForPatch), never installing by itself.
  if (detectMode() === "jailbreak") {
    const lookForPatch = () => import("./screens/safety.js").then((m) => m.lookForPatch({ alert: (a) => untilNotTyping().then(() => showAlert(a)) })).catch(() => {});
    setTimeout(lookForPatch, 6000);
    globalThis.addEventListener("ifizbox:reloaded", lookForPatch); // asked once a launch; this catches a late dpkg read
  }
  globalThis.addEventListener("ifizbox:reloaded", lookForSelf); // Home's Reload (screens/home.js reloadHome)
  // Push is on by default in the sideload app, once the signing server can push and nothing blocks it, unless the
  // user turned it off (core/push.js autoEnablePush). iOS's permission prompt shows here the first time; each launch
  // tries until it's on.
  if (detectMode() === "sideload") {
    // B406: push.register may show iOS's prompt, which would put the keyboard away: it waits until no one is typing
    const native = { call: (m, p) => (m === "push.register" ? untilNotTyping() : Promise.resolve()).then(() => nativeBridge().call(m, p)) };
    setTimeout(() => Promise.all([import("./core/push.js"), import("./signing/identity.js")])
      .then(([p, s]) => p.autoEnablePush({ native, server: s.getServer() })).catch(() => {}), 3000);
  }
  // F417a2: the app was closed while Cellular Installs had cellular data off: the shell puts it back, the page says so
  if (detectMode() === "sideload") {
    import("./signing/cellularrun.js").then((m) => m.sayPutBackAtLaunch(nativeBridge())).catch(() => {});
  }
  // F614: the free Apple ID's sign-in kept in the Keychain comes back (signing/freekeep.js)
  if (detectMode() === "sideload") import("./signing/freekeep.js").then((m) => m.restoreAtLaunch(nativeBridge())).catch(() => {});
  // F428: a VPN still to be turned back on after the app was left: asked first (signing/restoreask.js)
  if (detectMode() === "sideload") import("./signing/restoreask.js").then((m) => m.askRestore(nativeBridge())).catch(() => {});
  // F410b: the pairing of This iPhone, checked in the background at launch and on coming back (screens/installroute.js
  // quietPairingCheck says when it runs). A moment after, so a link or a tap that starts an install goes first.
  if (detectMode() === "sideload") {
    const visible = () => document.visibilityState === "visible";
    let launch = true; // until the launch's own, once the app is in front
    let soon = null;
    const checkPairing = () => {
      clearTimeout(soon);
      if (!visible()) return;
      soon = setTimeout(() => import("./signing/route.js").then((r) => {
        if (!visible()) return; // back again later
        const first = launch;
        const kept = Boolean(routeFailure());
        launch = false;
        return quietPairingCheck(nativeBridge(), settingsScreen.settings, { launch: first, visible,
          installing: () => r.installingNow() || Boolean(loadedScreen("queue")?.appQueueRunning()) })
          .then((did) => { if (first && kept && did === "off") launch = true; }); // couldn't run (another VPN, cellular): on coming back
      }).catch(() => {}), launch ? 5000 : 2000);
    };
    checkPairing();
    document.addEventListener("visibilitychange", checkPairing);
  }
  // The first launch after iFizBox updated itself (iOS closed the old one as it installed this one). F183: no note
  // pops up (the banner went with the update popups); the version line at the bottom of Home and Settings shows it.
  appVersion().then((v) => {
    if (!v) return;
    let last = null;
    try { last = localStorage.getItem(KEYS.lastVersion); localStorage.setItem(KEYS.lastVersion, v); } catch { return; }
    if (last && last !== v) {
      // The icon badge counted this very update: clear it; Changes sets it again with what's still waiting (user 2026-11-18).
      // B158: through upgradeNotices, so a count Changes already took goes straight back on instead of staying 0.
      upgradeNotices.updated();
    }
  }).catch(() => {});
  // F605: sideload app only: once, ask about the apps already installed (loaded after startup, never breaks it)
  if (detectMode() === "sideload") setTimeout(() => import("./screens/safarilinks.js").then((m) => m.askOpenLinksExisting()).catch(() => {}), 4000);
  // Back in the foreground after a while: look again (an essential update can come out while iFizBox sits in the
  // background, and iOS rarely cold-launches it).
  let lastEssential = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || Date.now() - lastEssential < 60 * 1000) return; // every return, once a minute at most
    lastEssential = Date.now();
    lookForSelf();
  });
}

// F89: Web Push went with the website's server. A browser that registered the old push service worker (sw.js,
// F10) drops it, so iOS stops waking it for pushes that no longer come.
if (!nativeBridge()) {
  // A new build on the site: get every file again and reload (screens/home.js refreshIfNewBuild), on open and on
  // each return to the foreground (a Home Screen web app rarely cold-launches), once a minute at most.
  // B406: the page load waits while a popup is up (B56), and once the user touched anything until they next leave.
  const busy = () => popupOpen() || userTouch.touched();
  const hold = async () => { while (busy()) { await whenNoPopup(); await userTouch.untilAway(); } };
  let lastBuildCheck = 0;
  const checkBuild = () => {
    if (document.visibilityState === "hidden" || Date.now() - lastBuildCheck < 60 * 1000) return;
    lastBuildCheck = Date.now();
    home.refreshIfNewBuild({ busy, hold }).catch(() => {});
  };
  checkBuild();
  document.addEventListener("visibilitychange", checkBuild);
  setTimeout(() => navigator.serviceWorker?.getRegistrations?.()
    .then((all) => Promise.all(all.map((r) => r.unregister()))).catch(() => {}), 3000);
}
