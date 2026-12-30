// The Filter panel on its own (screens/filterpanel.js): each page's filters stay its own, one panel at a time, and it
// goes away when its page is left. Search's use of it: screens/search.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeDocument, memStorage, tick } from "../fakes.test-helper.js";

globalThis.localStorage ??= memStorage();
globalThis.document = fakeDocument();
const listening = new Set(); // the hashchange listeners
globalThis.addEventListener = (type, f) => { if (type === "hashchange") listening.add(f); };
globalThis.removeEventListener = (type, f) => listening.delete(f);
const go = () => { for (const f of [...listening]) f(); };
const { openFilterPanel, emptyFilters, searchFilters, choiceGroup, option, PRICES, sectionOptions } = await import("./filterpanel.js");
const { rowIcon } = await import("../icons/rowicons.js");

const anchor = { getBoundingClientRect: () => ({ bottom: 100.4 }) };
function page(over = {}) {
  const p = { filters: emptyFilters(), open: true, changed: 0, closed: 0 };
  p.show = () => openFilterPanel({ filters: p.filters, anchor, alive: () => p.open,
    changed: () => p.changed++, closed: () => p.closed++, ...over });
  return p;
}
const panels = () => document.body.querySelectorAll(".filter-drop");
// A row of the panel opened last, by its label.
const rows = () => panels().at(-1).querySelectorAll(".cell-inner");
const row = (label) => rows().find((n) => n.textContent.startsWith(label));
const tap = (label) => row(label).click();

test("F426a: two pages' filters stay separate", async () => {
  const a = page(), b = page();
  const first = a.show();
  assert.equal(panels()[0].style.top, "100px", "under its anchor");
  assert.equal(row("Clear Filters"), undefined, "nothing set yet");
  await tap("Only Not Installed");
  await tap("All Themes");
  assert.deepEqual(searchFilters(a.filters), { section: "group:Themes", installed: "not" });
  assert.equal(a.changed, 2);
  assert.ok(row("Clear Filters"));
  first.close();
  await tick();
  assert.equal(a.closed, 1);
  assert.equal(panels().length, 0);

  b.show();
  assert.equal(searchFilters(b.filters), undefined, "the second page starts clean");
  assert.equal(row("Clear Filters"), undefined);
  await tap("Paid");
  assert.deepEqual(searchFilters(b.filters), { price: "paid" });
  assert.deepEqual(searchFilters(a.filters), { section: "group:Themes", installed: "not" });
  await tap("Clear Filters");
  assert.equal(searchFilters(b.filters), undefined);
  assert.deepEqual(searchFilters(a.filters), { section: "group:Themes", installed: "not" }, "clearing one leaves the other");
  assert.deepEqual([a.changed, b.changed], [2, 2]);

  a.show();
  await tick();
  assert.equal(b.closed, 1, "one panel at a time");
  assert.equal(panels().length, 1);
  a.open = false;
  go();
  await tick();
  assert.equal(panels().length, 0);
});

test("F426a: it closes once its page is left, and only then", async () => {
  const p = page();
  const panel = p.show();
  go();
  assert.equal(p.closed, 0, "its page is still the open one");
  p.open = false;
  go();
  await tick();
  assert.equal(p.closed, 1);
  assert.equal(panels().length, 0);
  assert.equal(listening.size, 0, "nothing listens on");
  panel.close();
  assert.equal(p.closed, 1, "closed once");
});

test("F426a: each page's filters are its own object", () => {
  assert.notEqual(emptyFilters(), emptyFilters());
});

const headers = () => panels().at(-1).querySelectorAll(".group-header").map((h) => h.textContent);

test("F648d: icons on every row; Updated; Works On in Lite only", async () => {
  const p = page();
  p.show();
  assert.deepEqual(headers(), ["Updated", "Installed", "Price", "Source", "Section"]);
  for (const cell of rows()) assert.ok(cell.querySelector(".cell-icon"), `no icon: ${cell.textContent}`);
  assert.match(panels().at(-1).textContent, /Tweaks don't say when they were updated\./);
  await tap("This Month");
  assert.deepEqual(searchFilters(p.filters), { updated: "30" });
  await tap("Any Time");
  assert.equal(searchFilters(p.filters), undefined);

  globalThis.ifizboxNative = { mode: "sideload" };
  try {
    const lite = page();
    lite.show();
    assert.deepEqual(headers(), ["Updated", "Installed", "Price", "Works On", "Source", "Section"]);
    for (const cell of rows()) assert.ok(cell.querySelector(".cell-icon"), `no icon: ${cell.textContent}`);
    await tap("Apple TV");
    assert.deepEqual(searchFilters(lite.filters), { platform: "tvos" });
  } finally {
    delete globalThis.ifizboxNative;
  }
});

test("F648d: Search In only when asked for, and Clear Filters takes it back; no Source rows for one source", async () => {
  const p = page({ everywhere: true });
  p.show();
  assert.equal(headers()[0], "Search In");
  assert.equal(row("Clear Filters"), undefined);
  await tap("Only My Sources");
  assert.equal(p.filters.mine, true);
  await tap("Clear Filters");
  assert.equal(p.filters.mine, null);
  assert.equal(row("Clear Filters"), undefined);

  page({ oneSource: true }).show();
  assert.ok(!headers().includes("Source") && !headers().includes("Search In"));
});

test("F648d: a page's own groups stand in for the packages' ones; Clear Filters leaves Sort", async () => {
  const p = page({ groups: (set) => [
    choiceGroup("Sort", [["Name", null, "sortName"], ["Author", "author", "sortAuthor"]].map(option), p.filters.sort, (v) => set("sort", v)),
    choiceGroup("Price", PRICES, p.filters.price, (v) => set("price", v)),
  ] });
  p.filters = { sort: null, price: null };
  p.show();
  assert.deepEqual(headers(), ["Sort", "Price"]);
  assert.equal(row("Show Incompatible"), undefined);
  await tap("Author");
  assert.equal(row("Clear Filters"), undefined, "a sort is not a filter");
  await tap("Paid");
  await tap("Clear Filters");
  assert.deepEqual(p.filters, { sort: "author", price: null });
  assert.equal(p.changed, 3);
});

test("F648d: a Section row has its Cydia icon, a drawn one where there is none, and its count when known", () => {
  const [all, group, games, odd] = sectionOptions(["Apps"], ["Games", "Zzz Made Up"], () => 1200);
  assert.equal(all.label, "All Sections");
  assert.equal(group.value, "group:Apps");
  assert.equal(group.icon.src, rowIcon("filterApps").src);
  assert.match(games.icon.src, /icons\/sections\/Games\./);
  assert.equal(odd.icon.src, rowIcon("sortSection").src);
  assert.equal(games.label, `Games (${(1200).toLocaleString()})`);
});
