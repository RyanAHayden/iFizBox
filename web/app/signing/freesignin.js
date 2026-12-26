// ---- B735: the free Apple ID's sign-in, over an install that waits for it --------------------------------------
// The Free Apple ID page's own flow (screens/free-apple-id.js: Sign In, code, setup checklist) on a sheet. It goes once
// signed in and set up; the install behind it then goes on. Loaded lazily (signing/freeappid.js signInFirst).
// B735a: setup's refresh of installed apps shows a progress page; it goes with the sheet, not left over the install.
//
//   await openSignIn({ native, sheet, free, every, hud })   true once signed in, false on Cancel
import { progressHUD } from "../nav/progress.js";
import { showSheet } from "../nav/sheet.js";
import { nativeBridge } from "../native.js";

export async function openSignIn({ native = nativeBridge(), sheet = showSheet, free = null, every = 300, hud = progressHUD } = {}) {
  free ??= await import("../screens/free-apple-id.js");
  const doc = globalThis.document;
  const scroll = doc.createElement("div");
  scroll.className = "sheet-scroll page-body";
  const cancel = doc.createElement("button");
  cancel.type = "button";
  cancel.className = "bar-button";
  cancel.textContent = "Cancel";
  return new Promise((resolve) => {
    let poll = null, close = null, answered = false;
    const shown = [];
    const keep = (label) => { const h = hud(label); shown.push(h); return h; };
    const answer = (ok) => {
      if (answered) return;
      answered = true;
      clearInterval(poll);
      // setup is done, so a failed refresh's alert has been read: nothing on its page is still wanted
      if (ok) for (const h of shown) if (!h.page?.busy) h.page?.close();
      close();
      resolve(ok);
    };
    scroll.append(free.freeRouteBlock({ native, page: true, signIn: true, hud: keep }));
    close = sheet({ title: free.FREE_PAGE_TITLE, body: scroll, left: cancel, right: null, escape: false });
    cancel.addEventListener("click", () => answer(false));
    poll = setInterval(() => { if (free.freeSetupDone()) answer(true); }, every);
  });
}
