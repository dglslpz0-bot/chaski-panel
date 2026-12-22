// Pantalla de plan y pago (Recurrente). Todo el cobro pasa por la función "billing" del servidor.
import { el, button, card, pill, choice, note, field, busy, toast, backHead } from "./kit.js";

const PLANS = [
  { id: "premium", name: "Premium", phones: "1 a 2 celulares", month: 9.99, year: 99 },
  { id: "familia", name: "Familia", phones: "3 a 6 celulares", month: 15, year: 149 },
  { id: "familia_grande", name: "Familia Grande", phones: "7 a 10 celulares", month: 20, year: 199, extraMonth: 3, extraYear: 30 },
];
const usd = (n) => "US$" + (Number.isInteger(n) ? n : n.toFixed(2));

export function licenseState(f) {
  const end = new Date(f.license_until).getTime();
  const days = Math.ceil((end - Date.now()) / 86400000);
  if (f.plan === "cortesia") return { days: Infinity, blocked: false, grace: false };
  const blocked = f.plan === "expired" || Date.now() > end + 5 * 86400000;
  return { days, blocked, grace: !blocked && days <= 0 };
}

const NAMES = { trial: "Prueba gratis", premium: "Premium", familia: "Familia", familia_grande: "Familia Grande", expired: "Vencido", cortesia: "Cortesía" };
const day = (d) => new Date(d).toLocaleDateString("es-GT", { day: "numeric", month: "long", year: "numeric" });
/** El plan en una línea, para Ajustes. */
export function planText(f) {
  const { days } = licenseState(f), name = NAMES[f.plan] || f.plan;
  if (f.plan === "cortesia") return "Cortesía, activo siempre";
  if (days <= 0) return `${name}, vencido`;
  return f.sub_status === "active" && !f.sub_cancel_at_period_end ? `${name}, se renueva el ${day(f.license_until)}` : `${name}, hasta el ${day(f.license_until)}`;
}

export function planView({ sb, show, state, back, logout }) {
  const f = state.family;
  const ls = licenseState(f);
  let interval = f.billing_interval || "month";
  let extra = f.extra_devices || 0;
  const body = el("div", { class: "stack" });

  async function call(payload) {
    const { data, error } = await sb.functions.invoke("billing", { body: { family_id: f.id, ...payload } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch (_) {}
      throw new Error(msg);
    }
    return data;
  }

  function render() {
    const cards = PLANS.map((p) => {
      const base = interval === "month" ? p.month : p.year;
      const ex = p.id === "familia_grande" ? extra * (interval === "month" ? p.extraMonth : p.extraYear) : 0;
      const current = f.plan === p.id && f.sub_status === "active" && (f.billing_interval || "month") === interval
        && (p.id !== "familia_grande" || (f.extra_devices || 0) === extra);
      const extraBox = p.id === "familia_grande" && el("div", { class: "stack" }, field("Celulares extra arriba de 10",
        el("input", { id: "extra", type: "number", min: 0, max: 90, value: extra,
          onchange: (e) => { extra = Math.max(0, Math.min(90, parseInt(e.target.value) || 0)); render(); } })),
        el("p", { class: "s" }, `${usd(interval === "month" ? p.extraMonth : p.extraYear)} por cada uno al ${interval === "month" ? "mes" : "año"}.`));
      return card(
        el("div", { class: "ends" }, el("h2", {}, p.name), current && pill("Tu plan", "ok")),
        el("div", {}, el("div", { class: "price" }, usd(+(base + ex).toFixed(2)), el("span", { class: "s" }, interval === "month" ? " al mes" : " al año")),
          el("div", { class: "s" }, p.phones + (p.id === "familia_grande" && extra ? ` + ${extra}` : "")),
          interval === "year" && el("b", { class: "small" }, `Ahorrás ${usd(+(p.month * 12 - p.year + (p.id === "familia_grande" ? extra * (p.extraMonth * 12 - p.extraYear) : 0)).toFixed(2))} al año`)),
        extraBox,
        button(current ? "Plan actual" : f.sub_status === "active" ? "Cambiar a este plan" : "Pagar con tarjeta", (e) => busy(e.currentTarget, async () => {
          const r = await call({ action: "checkout", plan: p.id, interval, extra_devices: p.id === "familia_grande" ? extra : 0 });
          location.href = r.checkout_url;
        }), { disabled: current, kind: current ? "sec" : "" }));
    });

    const sub = f.recurrente_subscription_id && ["active", "past_due"].includes(f.sub_status) && card(
      el("h2", {}, "Tu suscripción"),
      el("p", {}, f.sub_cancel_at_period_end
        ? `No se va a renovar. Seguís protegido hasta el ${day(f.license_until)}.` : `Se renueva sola el ${day(f.license_until)}.`),
      f.sub_status === "past_due" && el("div", { class: "card soft-urgent" }, "No pudimos cobrar la tarjeta. Recurrente lo va a reintentar."),
      f.sub_cancel_at_period_end
        ? button("Volver a activar la renovación", (e) => busy(e.currentTarget, async () => { await call({ action: "resume" }); f.sub_cancel_at_period_end = false; toast("Listo, se va a renovar."); render(); }))
        : button("Cancelar la renovación", (e) => busy(e.currentTarget, async () => { await call({ action: "cancel" }); f.sub_cancel_at_period_end = true; toast("Cancelada. No se te va a cobrar otra vez."); render(); }), { kind: "clear" }));

    body.replaceChildren(...[
      ls.blocked && el("div", { class: "card soft-urgent" }, el("h2", {}, "Tu suscripción venció"),
        el("p", {}, "Los bloqueos del celular se quitaron y ya no llegan alertas. Elegí un plan para volver a proteger a tu familia.")),
      ls.grace && el("div", { class: "card soft-urgent" }, "Tu plan venció. Tenés unos días de gracia antes de que se apague la protección."),
      f.plan === "cortesia" && card(el("p", {}, "Tu cuenta es de cortesía: está activa siempre, con hasta 10 celulares y sin pagos.")),
      f.plan === "trial" && !ls.blocked && note(`Estás en la prueba gratis: te quedan ${Math.max(ls.days, 0)} días. Todos los planes tienen todas las funciones.`),
      sub,
      choice([["month", "Mensual"], ["year", "Anual, 2 meses gratis"]], interval, { label: "Forma de pago", kind: "seg-pick", onpick: (v) => { interval = v; render(); } }).node,
      ...cards,
      note("El pago lo procesa Recurrente con tarjeta de crédito o débito. Podés cancelar cuando querás desde aquí."),
      !back && button("Cerrar sesión", logout, { kind: "clear" })].filter(Boolean));
  }
  render();
  show(back ? backHead("Tu plan", back) : el("header", { class: "head" }, el("h1", {}, "Tu plan")), body);
}
