// F626: the Apple TV Certificate group on Settings > Installation & Signing (the sideload build): certificates bought
// for an Apple TV, kept beside the iPhone's (core/appletv.js certs(), importCert(), removeCert()). Shown once an Apple
// TV is paired or such a certificate is kept. B829c: it is the iPhone's Certificate group (settings.js
// certificateGroup, passwordBlock) with the TV's certificates; a .mobileprovision alone goes with the iPhone's
// certificate, and the .p12 is wanted only when the app says that certificate isn't in it. The picks and the password
// stay in memory, never stored or logged by the page.
import { el } from "../nav/ui.js";
import { showAlert } from "../nav/alert.js";
import { showHUD } from "../nav/hud.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { detectMode } from "../core/settings.js";
import { appleTv } from "../core/appletv.js";
import { sortCertFiles, resolvePassword } from "../core/certfiles.js";
import { checkP12Password } from "../core/signing.js";
import { statusReady } from "../signing/device.js";
import { b64encode } from "../core/gsa.js";
import { certificateGroup, passwordBlock, showPasswordState, wantPasswordFocus, freeInUse,
  CERT_KEPT_FOOTER, CERT_NONE_FOOTER } from "./settings.js";

export const TV_CERT_HEADER = "Apple TV Certificate";
export const IPHONE_NONE_FOOTER = "This iPhone's certificate is used. Choose the Apple TV's .mobileprovision.";
export const IPHONE_KEPT_FOOTER = "Uses this iPhone's certificate.";
export const EXPIRED_FOOTER = "It has expired, so it can't sign apps. Import a new one.";
export const UNUSABLE_FOOTER = "This iPhone's certificate changed, so import it again.";
export const UNCOVERED_FOOTER = "Its profile doesn't list your Apple TV. Ask the seller to add it, with the Device ID on the Apple TV's page.";

const expiryDate = (s) => {
  const d = new Date(s ?? "");
  return Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};
const value = (label, text) => (String(text).length > 16 ? { label, subtitle: text } : { label, detail: text });

// What is wrong with the picks that wait, in the group's footer.
const stagedNote = (s) => s.why ?? (!s.profile ? "Choose the .mobileprovision too." : !s.p12 ? "Choose the .p12 too." : null);

/**
 * The groups, top to bottom, as certificateGroup() takes them, or none when there is nothing to show:
 * [{header, rows, has, staged, notes, footer, none, cert?}]. `staged`: what tvCertImport() holds; `iPhone`: a
 * certificate is set up on this iPhone (not a free Apple ID's, which no bought profile includes).
 */
export function tvCertParts({ certs = [], tvs = [], staged = null, iPhone = false } = {}) {
  if (!certs.length && !tvs.length && !staged) return [];
  const none = iPhone && !staged ? IPHONE_NONE_FOOTER : CERT_NONE_FOOTER;
  // the waiting picks belong to the group whose Replace it was, else the first
  const waits = Math.max(0, certs.findIndex((c) => c.id === staged?.replaces?.id));
  const parts = (certs.length ? certs : [null]).map((c, i) => {
    const covered = (c?.tvs ?? []).map((t) => t.name).join(", ");
    const problem = !c ? null : c.expired ? EXPIRED_FOOTER : c.unusable ? UNUSABLE_FOOTER
      : !covered && tvs.length > 0 ? UNCOVERED_FOOTER : null;
    return {
      header: i ? null : TV_CERT_HEADER,
      rows: c ? [value("Name", c.name || "Unknown"), value("Expires", c.expired ? "Expired" : expiryDate(c.expires)),
        value("Apple TVs", covered || (c.unusable ? "None" : "None Paired"))] : [],
      has: Boolean(c),
      staged: Boolean(staged) && i === waits,
      notes: [staged && i === waits ? stagedNote(staged) : null, problem].filter(Boolean),
      footer: c?.iPhone ? IPHONE_KEPT_FOOTER : CERT_KEPT_FOOTER,
      none,
      cert: c,
    };
  });
  return parts;
}

/**
 * Picking, the password and importing, apart from the page (for the tests). `tvs` is appleTv(native); `staged()` is
 * what is picked and waiting; `changed(certs?)` draws again, with the certificates now kept.
 */
export function tvCertImport({ tvs, alert = showAlert, hud = showHUD, changed = () => {}, sort = sortCertFiles,
  resolve = resolvePassword, check = checkP12Password }) {
  let staged = null, busy = false;
  const say = (title, message) => alert({ title, message, buttons: ["OK"] });

  // Replace Certificate: the new one takes the old one's place once it covers every TV the old one did.
  async function replaced(certs, { replaces, known }) {
    const fresh = certs.filter((c) => !known.includes(c.id));
    const covered = (t) => fresh.some((c) => c.tvs?.some((n) => n.id === t.id));
    if (!replaces || !fresh.length || !(replaces.tvs ?? []).every(covered)) return certs;
    return tvs.removeCert(replaces.id).catch(() => certs);
  }

  // `typing`: the Password field has the focus, so a wrong password draws nothing again.
  async function send(typing = false) {
    const s = staged, { p12, profile } = s;
    const done = hud("Importing");
    let certs;
    try {
      certs = await tvs.importCert({ ...(p12 ? { p12: b64encode(p12.bytes), password: s.password } : {}), profile: b64encode(profile.bytes) });
      certs = await replaced(certs, s);
      done();
    } catch (e) {
      done();
      if (p12 && e?.code === "wrong_password") {
        s.passwordOk = false;
        if (!typing) { s.focus = true; changed(); }
        return;
      }
      if (!p12 && (e?.code === "no_identity" || e?.code === "cert_not_in_profile")) s.why = e.message; // the .p12 is wanted
      else {
        staged = null; // refused for good: no note asks for another file
        await say("Couldn't Import", e?.message || "Something went wrong.");
      }
      changed();
      return;
    }
    staged = null;
    changed(certs);
  }

  return {
    staged: () => staged,
    clear() { staged = null; changed(); },
    /** A pick. `replaces`: the certificate whose Replace Certificate it was; `known`: the ids kept before it. */
    async add(files, { replaces = null, known = [] } = {}) {
      if (busy) return;
      busy = true;
      try {
        const done = hud("Reading");
        let found;
        try { found = await sort(files); } catch { found = { p12: null, profile: null, passwords: [] }; }
        done();
        if (found.tvProfile) found = { ...found, profile: found.tvProfile }; // B829e: here the TV's one wins
        if (!found.p12 && !found.profile && !found.passwords.length) {
          await say("No Certificate Files", "Choose your .p12, its .mobileprovision and (if you have one) a .txt with the password, or the .zip they came in.");
          return;
        }
        const kept = found.p12 ? null : staged; // a new .p12 has its own password
        const s = staged = { p12: found.p12 ?? staged?.p12 ?? null, profile: found.profile ?? staged?.profile ?? null,
          passwords: [...found.passwords, ...(staged?.passwords ?? [])], password: kept?.password ?? null,
          passwordOk: kept?.passwordOk ?? null, replaces: replaces ?? staged?.replaces ?? null, known };
        if (s.p12) {
          const r = await resolve(s.p12.bytes, s.password, s.passwords);
          Object.assign(s, { password: r.password, passwordOk: r.passwordOk, focus: r.locked });
        }
        if (!s.profile || (s.p12 && s.passwordOk !== true)) { changed(); return; }
        await send();
      } finally {
        busy = false;
      }
    },
    /** The Password field's entry; `done` once it is finished (a .p12 that can't be checked here is then tried). */
    async type(password, done = false) {
      const s = staged;
      if (busy || !s?.p12) return;
      s.password = password;
      const ok = await check(s.p12.bytes, password);
      if (busy || staged !== s || s.password !== password) return;
      s.passwordOk = ok;
      if (!s.profile || !(ok === true || (done && ok !== false))) return;
      busy = true;
      try { await send(true); } finally { busy = false; }
    },
  };
}

/**
 * B829e: a tvOS profile picked under the iPhone's Certificate (settings.js): imported with the iPhone's certificate,
 * else with the .p12 picked beside it. `saved`: the iPhone's saved password, tried on that .p12 too.
 */
export async function tvPickImport({ profile, p12 = null, passwords = [], saved = null },
  { tvs = appleTv(nativeBridge()), alert = showAlert, hud = showHUD, resolve = resolvePassword } = {}) {
  const say = (title, message) => alert({ title, message, buttons: ["OK"] });
  const done = hud("Importing");
  const send = (what) => tvs.importCert({ ...what, profile: b64encode(profile.bytes) });
  try {
    try {
      await send({});
    } catch (e) {
      if (!p12 || (e?.code !== "no_identity" && e?.code !== "cert_not_in_profile")) throw e;
      const { password } = await resolve(p12.bytes, saved, passwords);
      await send({ p12: b64encode(p12.bytes), password: password ?? "" });
    }
    done();
  } catch (e) {
    done();
    const hint = e?.code === "wrong_password" ? " Pick the files again with a .txt that holds the password." : "";
    await say("Couldn't Import for Apple TV", (e?.message || "Something went wrong.") + hint);
    return;
  }
  await say("Apple TV Profile Imported", "It's listed under Apple TV Certificate on Installation & Signing.");
}

/** The group as a block for the Installation & Signing page; `refresh()` reads the TVs and certificates again. */
export function tvCertSlot({ mode = detectMode(), native = nativeBridge(), alert = showAlert, hud = showHUD } = {}) {
  const slot = el("div", "tv-cert-slot");
  const tvs = appleTv(native);
  let certs = [], paired = [], iPhone = false, key = null, asked = 0;

  const flow = tvCertImport({ tvs, alert, hud, changed: (now) => { if (now) certs = now; draw(); } });
  const remove = async (c) => {
    if (!c) return flow.clear(); // only picks to drop
    const a = await alert({ title: "Remove Certificate?", message: "The Apple TV certificate, its key and profile are deleted from this iPhone's Keychain.",
      buttons: ["Cancel", "Remove"], cancel: 0, colors: { 1: "red" } });
    if (a.index !== 1) return;
    try {
      certs = await tvs.removeCert(c.id);
      flow.clear();
    } catch (e) {
      await alert({ title: "Couldn't Remove", message: e?.message || "Something went wrong.", buttons: ["OK"] });
    }
  };

  const draw = () => {
    const staged = flow.staged();
    const out = tvCertParts({ certs, tvs: paired, staged, iPhone }).map((p) => certificateGroup(slot, { ...p,
      remove: () => remove(p.cert),
      onFiles: (files) => flow.add(files, { replaces: p.cert, known: certs.map((c) => c.id) }) }));
    if (staged?.p12) {
      if (staged.focus) { staged.focus = false; wantPasswordFocus(slot); }
      const id = () => ({ p12: staged.p12.bytes, p12Name: staged.p12.name.split("/").pop(), password: staged.password, passwordOk: staged.passwordOk });
      const box = el("div", "group sign-files"); // as certificateBlock holds it: the side margins
      box.append(passwordBlock(slot, id(), null, async (password, done) => {
        await flow.type(password, done);
        if (flow.staged() === staged) showPasswordState(slot, id());
      }));
      out.push(box);
    }
    slot.replaceChildren(...out);
  };

  slot.refresh = async () => {
    if (mode !== "sideload" || !hasNativeCall(native)) return;
    const n = ++asked;
    const [list, kept, status] = await Promise.all([tvs.list().catch(() => null), tvs.certs().catch(() => null),
      native.call("signing.status", {}).catch(() => null)]);
    if (n !== asked) return;
    const mine = statusReady(status) && !freeInUse((typeof status === "string" ? JSON.parse(status) : status).identity);
    const next = JSON.stringify([list ?? paired, kept ?? certs, mine]);
    if (next === key) return; // nothing new: the rows under a finger stay
    paired = list ?? paired;
    certs = kept ?? certs;
    iPhone = mine;
    key = next;
    draw();
  };
  slot.ready = slot.refresh();
  return slot;
}
