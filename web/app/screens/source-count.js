// B676: words and numbers for an app source's count (Sources' badge, the page's All Apps). Pure, so node tests it.

// The thousands separator the Sources badge uses, for All Apps too.
export const countText = (n) => Number(n).toLocaleString();

// The footer under All Apps when Newest Copy Only (Source Filters) hides some of the source's apps; null when none.
export function hiddenCopiesNote(n) {
  if (!(n > 0)) return null;
  return `${countText(n)} ${n === 1 ? "app is" : "apps are"} hidden because another source has a newer version.`;
}
