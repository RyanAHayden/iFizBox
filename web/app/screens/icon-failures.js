// B648: icon URLs that failed to load, remembered only for a short while. A failure may be the network, not the
// icon, so after `ttl` ms the URL is asked again the next time its row is drawn.
export const ICON_RETRY_MS = 60000;

export function createIconFailures({ ttl = ICON_RETRY_MS, now = () => Date.now() } = {}) {
  const failed = new Map(); // url -> when it failed
  return {
    add(url) { failed.set(url, now()); },
    has(url) {
      const at = failed.get(url);
      if (at === undefined) return false;
      if (now() - at >= ttl) { failed.delete(url); return false; }
      return true;
    },
    clear() { failed.clear(); },
  };
}
