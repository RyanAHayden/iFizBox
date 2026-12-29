// The Safari extension that opens re-signed apps' site links in those apps (native/sideload/links/, the sideload
// build only). Its bridge calls:
//   links.status        {available, apps: {"<bundle id>": ["domain", ...]}, seen?}: available false in the jailbreak
//                       app or a build without the extension; seen: when Safari last asked for the map (ISO 8601)
//   links.setBanner     {on}: the Open banner on or off (links.status's banner, default true)
//   links.openSettings  {appSteps?}: Settings, Safari's extensions page where iOS opens it, else the app's own (and a
//                       floating guide that is up takes appSteps): {opened: "safari"|"app"}
import { NAME } from "../brand.js";

const NONE = { available: false, apps: {}, banner: true };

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

// F632: the floating guide (guide.*, F630) over Settings, with the rows as iOS 27 words them. SAFARI_GUIDE starts on
// Safari's page; APP_GUIDE on this app's own page, where the button lands when iOS refuses the Safari link. The
// extension carries the app's name.
const EXTENSION_GUIDE = [
  { header: "Extensions", rows: [NAME], mark: 0, caption: `tap ${NAME}` },
  { header: NAME, rows: ["Allow Extension", "Allow in Private Browsing"], mark: 0, caption: "turn it on" },
  { header: NAME, rows: ["All Websites"], mark: 0, caption: "tap All Websites" },
  { header: "All Websites", rows: ["Ask", "Deny", "Allow"], mark: 2, caption: "tap Allow" },
];
export const SAFARI_GUIDE = [
  { header: "Safari", rows: ["AutoFill", "Start Page Favorites", "Block Pop-ups", "Extensions", "Downloads"], mark: 3, caption: "scroll to Extensions" },
  ...EXTENSION_GUIDE,
];
export const APP_GUIDE = [
  { header: NAME, rows: ["‹"], mark: 0, caption: "tap ‹ at the top" }, // the app's page: only a back arrow, to Apps
  { header: "Apps", rows: ["Safari"], mark: 0, caption: "scroll to Safari" },
  ...SAFARI_GUIDE,
];

// Opens Settings, with the guide floating over it where it can start. It has to start first: iOS only does that while
// the app is in front. The shell swaps in appSteps itself when it has to open the app's page.
export async function openLinkSettings(native) {
  let floating = false;
  try { floating = Boolean((await native.call("guide.start", { steps: SAFARI_GUIDE }))?.supported); } catch { /* no guide: open as before */ }
  try {
    return await native.call("links.openSettings", floating ? { appSteps: APP_GUIDE } : {});
  } catch (e) {
    if (floating) native.call("guide.stop").catch(() => {});
    throw e;
  }
}

// F602: the Set Up page. iOS doesn't say whether a Safari extension is on, so the one proof is that Safari asked for the
// map (links.status's `seen`): the first two steps are done together, like This iPhone's Allow step.
export const LINKS_TITLE = "Open Links in Apps";
export const LINKS_SETUP_FOOTER = "Once is enough. Safari asks the extension each time you open a link.";
export const LINKS_ON_FOOTER = "It's on. Links to your re-signed apps open in them.";
// F604: the Open banner switch: its group, footer and bridge call (links.setBanner {on}); the banner is on by default
export const BANNER_LABEL = "Open Banner";
export const BANNER_FOOTER = "Adds an Open button to the site. Off, links still open the app on the first tap.";
export const bannerOn = (st) => st?.banner !== false;
export const setBanner = (native, on) => native.call("links.setBanner", { on: Boolean(on) });
export const linksOn = (st) => Boolean(st?.available && st.seen);
export function linksSteps(st) {
  const done = linksOn(st);
  return [
    { key: "turnOn", label: "1. Turn On in Safari", subtitle: "Settings > Apps > Safari > Extensions", done, next: !done },
    { key: "allow", label: "2. Allow on Every Website", subtitle: "Choose Allow, so it sees the links you open", done, next: !done },
  ];
}
