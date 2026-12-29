// F626: the Apple TV Certificate group on Settings > Installation & Signing (the sideload build): certificates bought
// for an Apple TV, kept beside the iPhone's (core/appletv.js certs(), importCert(), removeCert()). Shown once an Apple
// TV is paired or such a certificate is kept. Import takes the iPhone's files (.p12, .mobileprovision, a .txt with the
// password, or their .zip); the picks and the password stay in memory, never stored or logged by the page.
import { el, grouped } from "../nav/ui.js";
import { showAlert } from "../nav/alert.js";
import { showHUD } from "../nav/hud.js";
import { nativeBridge, hasNativeCall } from "../native.js";
import { detectMode } from "../core/settings.js";
import { appleTv } from "../core/appletv.js";
import { sortCertFiles, resolvePassword } from "../core/certfiles.js";
import { b64encode } from "../core/gsa.js";

export const TV_CERT_HEADER = "Apple TV Certificate";
export const TV_CERT_FOOTER = "For a certificate bought for an Apple TV. The iPhone's certificate stays as it is.";
export const EXPIRED_FOOTER = "It has expired, so it can't sign apps. Import a new one.";
export const UNCOVERED_FOOTER = "Its profile doesn't list your Apple TV. Ask the seller to add it, with the Device ID on the Apple TV's page.";
const ACCEPT = ".p12,.pfx,.mobileprovision,.txt,.zip,application/x-pkcs12,application/zip,text/plain";

const expiryDate = (s) => {
  const d = new Date(s ?? "");
  return Number.isNaN(d.getTime()) ? "Unknown" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};
const value = (label, text) => (String(text).length > 16 ? { label, subtitle: text } : { label, detail: text });

/**
 * The group's parts, top to bottom, or none when there is nothing to show: [{header?, rows, footer?, warn?, buttons?}].
 * `buttons`: [{label, red?, onClick}] under the rows. `staged`: {p12?, profile?} picked, not yet both.
 */
export function tvCertParts({ certs = [], tvs = [], staged = null, pick = () => {}, remove = () => {} } = {}) {
  if (!certs.length && !tvs.length && !staged) return [];
  const parts = certs.map((c) => {
    const covered = (c.tvs ?? []).map((t) => t.name).join(", ");
    const uncovered = !c.expired && !covered && tvs.length > 0;
    return {
      rows: [value("Name", c.name || "Unknown"), value("Expires", c.expired ? "Expired" : expiryDate(c.expires)),
        value("Apple TVs", covered || "None Paired")],
      footer: c.expired ? EXPIRED_FOOTER : uncovered ? UNCOVERED_FOOTER : null,
      warn: Boolean(c.expired || uncovered),
      buttons: [...(c.expired || uncovered ? [{ label: "Import Certificate", onClick: pick }] : []),
        { label: "Remove", red: true, onClick: () => remove(c) }],
    };
  });
  const import_ = { label: "Import Certificate", cls: "sign-import", onClick: pick };
  if (staged) {
    const missing = !staged.p12 ? "Choose the .p12 too." : !staged.profile ? "Choose the .mobileprovision too." : null;
    parts.push({ rows: [value(".p12", staged.p12?.name.split("/").pop() ?? "None"),
      value(".mobileprovision", staged.profile?.name.split("/").pop() ?? "None"), import_], footer: missing });
  } else if (!parts.length || parts.some((p) => !p.warn)) {
    // only warning groups: the fix already has its button there, so no second Import under them
    parts.push({ rows: [...(certs.length ? [] : [{ label: "Certificate", detail: "None" }]), import_], footer: TV_CERT_FOOTER });
  }
  parts[0].header = TV_CERT_HEADER;
  return parts;
}

/**
 * Picking, asking the password and importing, apart from the page (for the tests). `tvs` is appleTv(native);
 * `staged()` is what is picked and waiting; `changed(certs?)` draws again, with the certificates now kept.
 */
export function tvCertImport({ tvs, alert = showAlert, hud = showHUD, changed = () => {}, sort = sortCertFiles, resolve = resolvePassword }) {
  let staged = null, busy = false;
  const say = (title, message) => alert({ title, message, buttons: ["OK"] });

  async function send() {
    const { p12, profile, passwords } = staged;
    const found = await resolve(p12.bytes, null, passwords);
    let password = found.passwordOk === true ? found.password : null;
    let message = `Type the password ${p12.name.split("/").pop()} was exported with.`;
    for (;;) {
      if (password === null) {
        const a = await alert({ title: "Certificate Password", message, input: { type: "password", placeholder: "Password" },
          buttons: ["Cancel", "Import"], cancel: 0 });
        if (a.index !== 1) return null;
        password = a.value ?? "";
      }
      const done = hud("Importing");
      try {
        const certs = await tvs.importCert({ p12: b64encode(p12.bytes), password, profile: b64encode(profile.bytes) });
        done();
        return certs;
      } catch (e) {
        done();
        if (e?.code !== "wrong_password") {
          await say("Couldn't Import", e?.message || "Something went wrong.");
          return null;
        }
        password = null;
        message = "Wrong password. Try again.";
      }
    }
  }

  return {
    staged: () => staged,
    async add(files) {
      if (busy) return;
      busy = true;
      try {
        let found;
        try { found = await sort(files); } catch { found = { p12: null, profile: null, passwords: [] }; }
        if (!found.p12 && !found.profile && !found.passwords.length) {
          await say("No Certificate Files", "Choose your .p12, its .mobileprovision and (if you have one) a .txt with the password, or the .zip they came in.");
          return;
        }
        staged = { p12: found.p12 ?? staged?.p12 ?? null, profile: found.profile ?? staged?.profile ?? null,
          passwords: [...found.passwords, ...(staged?.passwords ?? [])] };
        if (!staged.p12 || !staged.profile) { changed(); return; }
        const certs = await send();
        staged = null;
        changed(certs ?? undefined);
      } finally {
        busy = false;
      }
    },
  };
}

/** The group as a block for the Installation & Signing page; `refresh()` reads the TVs and certificates again. */
export function tvCertSlot({ mode = detectMode(), native = nativeBridge(), alert = showAlert, hud = showHUD } = {}) {
  const slot = el("div", "tv-cert-slot");
  const tvs = appleTv(native);
  let certs = [], paired = [], key = "[]", asked = 0;

  const input = Object.assign(el("input", "visually-hidden"), { type: "file", accept: ACCEPT, multiple: true });
  const pick = () => input.click(); // in the tap itself, or iOS opens no picker
  const remove = async (c) => {
    const a = await alert({ title: "Remove Certificate?", message: "The Apple TV certificate, its key and profile are deleted from this iPhone's Keychain.",
      buttons: ["Cancel", "Remove"], cancel: 0, colors: { 1: "red" } });
    if (a.index !== 1) return;
    try {
      certs = await tvs.removeCert(c.id);
      draw();
    } catch (e) {
      await alert({ title: "Couldn't Remove", message: e?.message || "Something went wrong.", buttons: ["OK"] });
    }
  };
  const flow = tvCertImport({ tvs, alert, hud, changed: (now) => { if (now) certs = now; draw(); } });
  input.addEventListener("change", async () => {
    const files = await Promise.all([...(input.files ?? [])].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    input.value = "";
    if (files.length) await flow.add(files);
  });

  const draw = () => {
    const parts = tvCertParts({ certs, tvs: paired, staged: flow.staged(), pick, remove });
    const out = parts.map((p) => {
      const frag = grouped([{ header: p.header, rows: p.rows, footer: p.footer }]);
      const group = frag.querySelector(".group");
      if (p.warn) group.querySelector(".group-footer")?.classList.add("sign-warning");
      if (p.buttons) {
        const pair = el("div", "button-pair");
        for (const b of p.buttons) {
          const button = el("button", `cell-inner pair-button ${b.red ? "delete-button" : "sign-import"}`, b.label);
          button.type = "button";
          button.addEventListener("click", () => b.onClick());
          pair.append(button);
        }
        group.querySelector(".table").after(pair);
      }
      return group;
    });
    slot.replaceChildren(...(out.length ? [...out, input] : []));
  };

  slot.refresh = async () => {
    if (mode !== "sideload" || !hasNativeCall(native)) return;
    const n = ++asked;
    const [list, kept] = await Promise.all([tvs.list().catch(() => null), tvs.certs().catch(() => null)]);
    if (n !== asked) return;
    const next = JSON.stringify([list ?? paired, kept ?? certs]);
    if (next === key) return; // nothing new: the rows under a finger stay
    paired = list ?? paired;
    certs = kept ?? certs;
    key = next;
    draw();
  };
  slot.ready = slot.refresh();
  return slot;
}
