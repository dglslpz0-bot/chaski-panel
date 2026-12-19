// Pantalla de plan y pago (Recurrente). Todo el cobro pasa por la función "billing" del servidor.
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

export function planView({ sb, el, show, toast, busy, state, back }) {
  const f = state.family;
  const ls = licenseState(f);
  let interval = f.billing_interval || "month";
  let extra = f.extra_devices || 0;
  const body = el("div");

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
      const extraInput = p.id === "familia_grande" && el("div", {},
        el("label", { for: "extra" }, "Celulares extra arriba de 10"),
        el("input", { id: "extra", type: "number", min: 0, max: 90, value: extra,
          onchange: (e) => { extra = Math.max(0, Math.min(90, parseInt(e.target.value) || 0)); render(); } }),
        el("p", { class: "muted small" }, `${usd(interval === "month" ? p.extraMonth : p.extraYear)} por cada uno al ${interval === "month" ? "mes" : "año"}.`));
      return el("div", { class: "card" },
        el("div", { class: "spread" }, el("h2", {}, p.name), current && el("span", { class: "pill ok" }, "Tu plan")),
        el("p", { class: "muted" }, p.phones + (p.id === "familia_grande" && extra ? ` + ${extra}` : "")),
        el("p", { style: "font-size:26px;font-weight:700;margin:6px 0" }, usd(+(base + ex).toFixed(2)),
          el("span", { class: "muted small" }, interval === "month" ? " al mes" : " al año")),
        interval === "year" && el("p", { class: "small", style: "color:var(--teal)" }, `Ahorrás ${usd(+(p.month * 12 - p.year + (p.id === "familia_grande" ? extra * (p.extraMonth * 12 - p.extraYear) : 0)).toFixed(2))} al año`),
        extraInput,
        el("button", { style: "margin-top:10px", disabled: current, onclick: (e) => busy(e.target, async () => {
          const r = await call({ action: "checkout", plan: p.id, interval, extra_devices: p.id === "familia_grande" ? extra : 0 });
          location.href = r.checkout_url;
        }) }, current ? "Plan actual" : f.sub_status === "active" ? "Cambiar a este plan" : "Pagar con tarjeta"));
    });

    const sub = f.recurrente_subscription_id && ["active", "past_due"].includes(f.sub_status) && el("div", { class: "card" },
      el("h3", {}, "Tu suscripción"),
      el("p", {}, f.sub_cancel_at_period_end
        ? `No se va a renovar. Seguís protegido hasta el ${new Date(f.license_until).toLocaleDateString("es-GT")}.`
        : `Se renueva sola el ${new Date(f.license_until).toLocaleDateString("es-GT")}.`),
      f.sub_status === "past_due" && el("p", { class: "pill bad" }, "No pudimos cobrar la tarjeta. Recurrente lo va a reintentar."),
      f.sub_cancel_at_period_end
        ? el("button", { onclick: (e) => busy(e.target, async () => { await call({ action: "resume" }); f.sub_cancel_at_period_end = false; toast("Listo, se va a renovar."); render(); }) }, "Volver a activar la renovación")
        : el("button", { class: "ghost", onclick: (e) => busy(e.target, async () => { await call({ action: "cancel" }); f.sub_cancel_at_period_end = true; toast("Cancelada. No se te va a cobrar otra vez."); render(); }) }, "Cancelar la renovación"));

    body.replaceChildren(...[
      el("div", { class: "spread" }, el("h1", {}, "Tu plan"), back && el("button", { class: "ghost", onclick: back }, "Volver")),
      ls.blocked && el("div", { class: "card alert-crit" }, el("h3", {}, "Tu suscripción venció"),
        el("p", {}, "Los bloqueos del celular se quitaron y ya no llegan alertas. Elegí un plan para volver a proteger a tu familia.")),
      ls.grace && el("div", { class: "card alert-crit" }, el("p", {}, "Tu plan venció. Tenés unos días de gracia antes de que se apague la protección.")),
      f.plan === "cortesia" && el("div", { class: "card" }, el("p", {}, "Tu cuenta es de cortesía: está activa siempre, con hasta 10 celulares y sin pagos.")),
      f.plan === "trial" && !ls.blocked && el("p", { class: "muted" }, `Estás en la prueba gratis: te quedan ${Math.max(ls.days, 0)} días. Todos los planes tienen todas las funciones.`),
      sub,
      el("div", { class: "tabs", role: "tablist" },
        [["month", "Mensual"], ["year", "Anual (2 meses gratis)"]].map(([id, label]) =>
          el("button", { role: "tab", "aria-selected": String(id === interval), onclick: () => { interval = id; render(); } }, label))),
      el("div", { class: "grid" }, cards),
      el("p", { class: "muted small" }, "El pago lo procesa Recurrente con tarjeta de crédito o débito. Podés cancelar cuando querás desde aquí.")].filter(Boolean));
  }
  render();
  show(body);
}
