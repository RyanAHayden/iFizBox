// The Safari extension that opens re-signed apps' site links in those apps (native/sideload/links/, the sideload
// build only). Its bridge calls:
//   links.status        {available, apps: {"<bundle id>": ["domain", ...]}, seen?}: available false in the jailbreak
//                       app or a build without the extension; seen: when Safari last asked for the map (ISO 8601)
//   links.openSettings  Settings, Safari's extensions page where iOS opens it, else the app's own: {opened: "safari"|"app"}

const NONE = { available: false, apps: {} };

// The status, or NONE without a bridge or when the call fails.
export async function linksStatus(native) {
  if (!native?.call) return NONE;
  try {
    const st = await native.call("links.status");
    return st && typeof st === "object" ? { ...NONE, ...st } : NONE;
  } catch {
    return NONE;
  }
}

export const openLinkSettings = (native) => native.call("links.openSettings");
