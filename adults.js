// Adultos de la familia: invitar, aceptar una invitación y quitar. La llave de la familia nunca pasa sin cifrar:
// el enlace lleva el secreto después del #, que el navegador no manda a ningún servidor.
import { rewrapFamilyKey, unlockFamilyKey, newSecret, rememberKey } from "./crypto.js";
import { el, icon, button, card, tile, item, pill, field, busy, toast, face, backHead } from "./kit.js";

const SAVED = "chaski-invitacion";

/** Guarda la invitación del enlace (mientras la persona crea su cuenta) y limpia la dirección. */
export function catchInvite() {
  const m = location.hash.match(/^#invitacion=([0-9a-f-]{36})\.([\w-]{22})$/);
  if (!m) return;
  localStorage.setItem(SAVED, JSON.stringify({ id: m[1], secret: m[2], at: Date.now() }));
  history.replaceState(null, "", location.pathname + location.search);
}
export function pendingInvite() {
  try {
    const i = JSON.parse(localStorage.getItem(SAVED));
    if (i && Date.now() - i.at < 86400000) return i;
  } catch { /* dato viejo */ }
  localStorage.removeItem(SAVED);
  return null;
}
export const dropInvite = () => localStorage.removeItem(SAVED);

/** Quien recibió el enlace elige su nombre y su propia clave. */
export async function acceptInviteView(ui, done) {
  const { show, sb, state } = ui;
  const inv = pendingInvite();
  const { data, error } = await sb.rpc("get_invite", { p_id: inv.id });
  if (error) {
    return show(card(el("h1", {}, "No se pudo abrir la invitación"), el("p", {}, error.message),
      button("Continuar sin invitación", () => { dropInvite(); done(); })));
  }
  const name = el("input", { id: "adult-name", value: "Mamá", maxlength: 30 });
  const p1 = el("input", { id: "ap1", type: "password", minlength: 10, autocomplete: "new-password" });
  const p2 = el("input", { id: "ap2", type: "password", minlength: 10, autocomplete: "new-password" });
  show(el("div", { class: "intro" }, tile(icon("heart", 30), "sun", "lg"), el("h1", {}, `Unite a ${data.family_name}`),
    el("p", { class: "muted" }, `${data.invited_by} te invitó a acompañar a sus hijos en Chaski. Vas a ver lo mismo y podrás cambiar las reglas.`)),
  el("form", { class: "stack", onsubmit: async (e) => {
    e.preventDefault();
    await busy(e.submitter, async () => {
      if (!name.value.trim()) throw new Error("Escribí cómo te va a llamar la app.");
      if (p1.value.length < 10) throw new Error("Tu clave debe tener al menos 10 caracteres.");
      if (p1.value !== p2.value) throw new Error("Las claves no coinciden.");
      const k = await rewrapFamilyKey(data, inv.secret, p1.value);
      const { data: family, error: err } = await sb.rpc("accept_invite", { p_id: inv.id, p_name: name.value.trim(), p_wrapped: k.wrapped, p_salt: k.salt, p_iv: k.iv });
      if (err) throw err;
      state.key = await unlockFamilyKey({ wrapped_private_key: k.wrapped, key_salt: k.salt, key_iv: k.iv }, p1.value);
      await rememberKey(family, state.key);
      dropInvite(); done();
    });
  } },
    card(field("Cómo te va a llamar la app", name), field("Tu clave (mínimo 10 caracteres)", p1), field("Repetí la clave", p2),
      el("p", { class: "s" }, el("b", {}, "Es solo tuya. Anotala: nadie la puede recuperar."))),
    el("p", { class: "note" }, "Los hijos ven en su celular que vos también los supervisás."),
    el("button", { type: "submit" }, "Unirme")));
}

export async function adultsView(ui, back) {
  const { show, sb, state } = ui;
  const { data: adults, error } = await sb.from("family_members").select("user_id,display_name,is_owner,created_at").eq("family_id", state.family.id).order("created_at");
  if (error) return toast(error.message);
  const me = adults.find((a) => a.user_id === state.user.id);
  const pass = el("input", { id: "inv-pass", type: "password", autocomplete: "current-password" });
  const result = el("div", { class: "stack" });

  const remove = (a) => button(a.user_id === state.user.id ? "Salir" : "Quitar", (e) => {
    const self = a.user_id === state.user.id;
    if (!confirm(self ? "¿Salir de esta familia? Vas a dejar de ver los celulares." : `¿Quitar a ${a.display_name}? Deja de ver los celulares de inmediato.`)) return;
    busy(e.currentTarget, async () => {
      const { error: err } = await sb.rpc("remove_adult", { p_user: a.user_id });
      if (err) throw err;
      if (self) location.reload(); else adultsView(ui, back);
    });
  }, { kind: "text bad" });

  show(...[backHead("Adultos", back),
    card(el("div", { class: "list" }, adults.map((a) => item({ lead: face(a.display_name || "Adulto"), title: (a.display_name || "Adulto") + (a.user_id === state.user.id ? " (vos)" : ""),
      sub: a.is_owner ? "Creó la familia" : "Ve lo mismo y puede cambiar reglas", right: !a.is_owner && (me?.is_owner || a === me) && remove(a) })))),
    me?.is_owner && adults.length < 4 && el("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      await busy(e.submitter, async () => {
        const { data: mine, error: e1 } = await sb.from("member_keys").select("*").eq("user_id", state.user.id).single();
        if (e1) throw e1;
        const secret = newSecret();
        const k = await rewrapFamilyKey(mine, pass.value, secret).catch(() => { throw new Error("Clave familiar incorrecta."); });
        const { data: id, error: e2 } = await sb.rpc("create_invite", { p_wrapped: k.wrapped, p_salt: k.salt, p_iv: k.iv });
        if (e2) throw e2;
        pass.value = "";
        const link = `${location.origin}${location.pathname}#invitacion=${id}.${secret}`;
        result.replaceChildren(item({ lead: tile(icon("lock"), "tint"), title: "El enlace sirve una sola vez", sub: "Vence en 24 horas. Mandalo solo a esa persona." }),
          el("p", { class: "msgline small", id: "inv-link" }, link),
          el("div", { class: "pair" },
            navigator.share && button("Compartir", () => navigator.share({ text: "Te invito a nuestra familia en Chaski:", url: link }).catch(() => {})),
            button("Copiar", () => navigator.clipboard.writeText(link).then(() => toast("Enlace copiado."), () => toast("No se pudo copiar. Mantené presionado el enlace.")), { kind: "sec" })));
      });
    } },
      el("h2", {}, "Invitar a otro adulto"),
      el("p", { class: "s" }, "Va a ver mensajes, ubicación y alertas, y a poder cambiar reglas. Usa su propia cuenta y su propia clave: no le das la tuya. Pueden ser hasta 4 adultos."),
      field("Tu clave familiar", pass), el("button", { type: "submit" }, "Crear enlace"), result)].filter(Boolean));
}
