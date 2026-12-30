// Running Cellular Installs (core/cellularshortcut.js), and saying that cellular data is back on after it.
import { NAME } from "../brand.js";
import { backOnNotice, putBackAlert, putBackAtLaunch, runShortcut } from "../core/cellularshortcut.js";
import { alertOK } from "../nav/alert.js";
import { showNoticeBar } from "../nav/undobar.js";

async function say(putBack, alert) {
  const a = putBackAlert(putBack, NAME);
  if (a) await alert(a.title, a.message);
  return putBack;
}
// The run's answer, once any put-back was said; a run that worked says so in passing.
export async function runCellular(native, alert = alertOK, notice = showNoticeBar) {
  const r = await runShortcut(native);
  const message = backOnNotice(r);
  if (message) notice({ message });
  await say(r?.putBack ?? null, alert);
  return r;
}
// At launch: a run the app was closed during.
export const sayPutBackAtLaunch = (native, alert = alertOK) => putBackAtLaunch(native).then((p) => say(p, alert));
