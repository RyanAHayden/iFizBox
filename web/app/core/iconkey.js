// F583: where an icon kept on the phone lives. The native shell stores every app/package/source icon it fetches on disk
// (native/Sources/IconCache.swift) under a key made from the icon's network URL, and serves it as
// ifizbox://app/icon/<key>. This is the key, the same function as IconCache.key in Swift (two FNV-1a 32-bit hashes of the
// URL's UTF-8 bytes, one per seed, as 16 hex digits). Pure; the vectors in appindex.test.js pin both sides. Its own module with no imports, so the native backend loads only this at startup.
const SEEDS = [0x811c9dc5, 0x01000193 ^ 0x9e3779b9];

function fnv(bytes, seed) {
  let h = seed >>> 0;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

export function iconKey(url) {
  const bytes = new TextEncoder().encode(String(url ?? ""));
  return SEEDS.map((s) => fnv(bytes, s)).join("");
}

// The shell's URL for a kept icon (it answers 404 when it has none).
export function keptIconUrl(url, origin = "ifizbox://app") {
  return `${origin}/icon/${iconKey(url)}`;
}
