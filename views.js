// Alertas, mensajes por contacto y uso de apps y sitios.
import { groupByContact, byDay, legacyScreenText, usageOfDay, dayKey, modeBands, limitToday, sameChat, matches, describeSite } from "./history.js";
import { el, icon, button, card, tile, item, pill, note, busy, toast, choice, face, bar, ribbon, legend, toSegs, appColors, appTile, fmt, fmtTime, fmtLong, minuteOf } from "./kit.js";
import { loadExtras } from "./extras.js";

const shift = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return dayKey(d); };
const fmtDay = (key) => {
  const t = new Date(key + "T12:00:00").toLocaleDateString("es-GT", { weekday: "long", day: "numeric", month: "long" });
  return key === shift(0) ? "Hoy, " + t : key === shift(-1) ? "Ayer, " + t : t[0].toUpperCase() + t.slice(1);
};
const shortDay = (key) => key === shift(0) ? "Hoy" : key === shift(-1) ? "Ayer" : new Date(key + "T12:00:00").toLocaleDateString("es-GT", { weekday: "short", day: "numeric" });
/** La hora si fue hoy; si no, el día y la hora. */
export const whenText = (t) => { const k = dayKey(t); return k === shift(0) ? fmtTime(t) : `${shortDay(k)}, ${fmtTime(t)}`; };

/** Lo último que se dijo en un chat, con quién lo dijo si no es obvio. */
export const lastLine = (d, c) => (c.last.out ? `${d.child_name}: ` : c.last.from !== c.name ? `${c.last.from}: ` : "") + c.last.text;

// ---------- alertas ----------
const TITLES = { imagen_explicita: "Imagen para adultos en pantalla", imagen_sugerente: "Imagen sugerente en pantalla",
  texto: "Palabras o búsqueda sexual", riesgo: "Alguien le pide fotos, secretos o verse",
  amenaza: "Amenaza, chantaje o lo animan a hacerse daño", acoso: "Posible acoso", insulto: "Malas palabras o insultos" };
export const alertTitle = (e) => TITLES[e.p?.type] || "Alerta";
const ADVICE = {
  riesgo: "Hablá con tu hijo con calma y sin regañar: no está en problemas. No borren nada, guardá capturas. Si es un adulto o un desconocido, bloquealo y denuncialo ante el Ministerio Público.",
  amenaza: "Hablalo hoy mismo con tu hijo. Si lo chantajean con fotos, no paguen ni manden nada: guardá las pruebas y denuncialo. Si lo animan a hacerse daño, buscá apoyo del colegio o de un profesional.",
  acoso: "Preguntale cómo se siente en ese grupo. Si se repite, guardá capturas y hablalo con el colegio.",
  insulto: "Es común entre amigos a esta edad. Si se vuelve frecuente o es contra él, vale la pena platicar sobre respeto.",
};
const isImage = (e) => /^imagen/.test(e.p?.type || "");

export async function alertsView(ui, d) {
  const evs = await ui.loadEvents(d, ["alert", "status"]);
  const of = (s) => evs.filter((e) => e.kind === "alert" && e.severity === s);
  const urgent = of("critical"), review = of("warning"), info = of("info"), status = evs.filter((e) => e.kind === "status");
  const list = (title, rows, max = 6) => {
    if (!rows.length) return null;
    const box = el("div", { class: "list" }, rows.slice(0, max));
    const c = card(el("h2", {}, title), box);
    if (rows.length > max) c.append(button(`Ver ${rows.length - max} más`, (e) => { box.append(...rows.slice(max)); e.currentTarget.remove(); }, { kind: "sec" }));
    return c;
  };
  return [
    !urgent.length && !review.length && card(item({ lead: tile(icon("check"), "tint"), title: "Nada urgente", sub: "Te avisamos si aparece algo que tengas que ver." })),
    urgent.length > 0 && urgentCard(ui, d, urgent[0]),
    list("Otras urgentes", urgent.slice(1).map((e) => alertRow(ui, d, e, "urgent"))),
    list("Para revisar", review.map((e) => alertRow(ui, d, e, "sun-l"))),
    list("Para saber", info.map((e) => alertRow(ui, d, e, "plain"))),
    list("Avisos del celular", status.map((e) => item({ title: statusText(e.p || {}), sub: whenText(e.occurred_at) })), 4),
  ];
}

function urgentCard(ui, d, e) {
  return el("section", { class: "card soft-urgent" },
    el("div", { class: "row" }, pill("Urgente", "urgent"), el("b", { class: "small" }, `${whenText(e.occurred_at)}${e.p?.app ? " · " + e.p.app : ""}`)),
    el("h2", {}, alertTitle(e)), ...alertBody(ui, d, e));
}

/** Renglón que se abre para ver el detalle. */
function alertRow(ui, d, e, tone) {
  return el("details", {}, el("summary", { class: "item" }, tile(icon(isImage(e) ? "image" : "chat"), tone),
    el("div", { class: "grow" }, el("div", { class: "t" }, alertTitle(e)), el("div", { class: "s one" }, [whenText(e.occurred_at), e.p?.app, e.p?.from].filter(Boolean).join(" · "))), el("span", { class: "chev" }, icon("down", 18))),
  el("div", { class: "more" }, ...alertBody(ui, d, e)));
}

function alertBody(ui, d, e) {
  const p = e.p || {};
  const who = isImage(e) ? null : p.typed_by_child === true ? `Lo escribió ${d.child_name}` : p.from ? `De: ${p.from}` : p.typed_by_child === false ? `Lo recibió ${d.child_name}` : null;
  return [
    who && el("div", { class: "s" }, who),
    p.thumb && el("img", { class: "thumb", alt: "Miniatura difuminada de la pantalla", src: "data:image/jpeg;base64," + p.thumb }),
    p.text && el("div", { class: "quote" }, p.text),
    p.term && el("div", { class: "s" }, "Lo que se detectó: ", el("b", {}, p.term)),
    ADVICE[p.type] && el("div", { class: "advice" }, icon("heart", 20), el("div", {}, el("b", {}, "Qué hacer"), el("div", {}, ADVICE[p.type]))),
    p.from && button("Ver la conversación", () => ui.go("mensajes", { alert: p })),
  ].filter(Boolean);
}

function statusText({ event: ev, title, minutes }) {
  if (ev === "task_done") return `Tu hijo dice que ya hizo: ${title}. Aprobala en Tareas para darle ${minutes} minutos.`;
  return ({ paired: "El celular se enlazó y aceptó el consentimiento.", accessibility_on: "La revisión de pantalla se encendió.",
    updated: "Chaski se actualizó en el celular.", update_none: "El celular ya tiene la última versión de Chaski.",
    update_failed: "No se pudo actualizar Chaski en el celular.",
    accessibility_off: "La revisión de pantalla se apagó.", license_expired_released: "La suscripción venció y se quitaron los bloqueos." })[ev] || ev;
}

// ---------- mensajes por contacto ----------
const PAGE = 600;

/** want: { key } abre un chat, { alert } abre el chat de una alerta. */
export async function messagesView(ui, d, want) {
  let [events, alerts] = await Promise.all([ui.loadEvents(d, ["message"], PAGE), ui.loadEvents(d, ["alert"], 60)]);
  if (!events.length) return [card(item({ lead: tile(icon("chat")), title: "Todavía no hay mensajes", sub: d.notifications_ok ? "Van a aparecer aquí, agrupados por contacto." : "Los mensajes están apagados en su celular. Revisalo en Ajustes." }))];
  let more = events.length === PAGE, only = "", chats = groupByContact(events);
  const flags = alerts.filter((e) => e.severity !== "info").map((e) => e.p);
  const search = el("input", { id: "msearch", type: "search", placeholder: "Buscar contacto o palabra", "aria-label": "Buscar contacto o palabra", oninput: () => paint() });
  const chips = el("div"), list = el("div", { class: "stack" });

  const paintChips = () => {
    const apps = [...new Set(chats.map((c) => c.app))].filter(Boolean);
    chips.replaceChildren(apps.length > 1 ? choice([["", "Todos"], ...apps.map((a) => [a, a])], only, { label: "Filtrar por app", kind: "chips", onpick: (a) => { only = a; paint(); } }).node : "");
  };
  const paint = () => {
    const q = search.value, found = chats.filter((c) => (!only || c.app === only) && matches(c, q)), days = new Map();
    found.forEach((c) => { const k = dayKey(c.last.t); days.set(k, [...(days.get(k) || []), c]); });
    const old = legacyScreenText(events);
    list.replaceChildren(...[
      ...[...days].map(([day, cs]) => card(el("b", { class: "s" }, fmtDay(day)), el("div", { class: "list" }, cs.map((c) => item({
        lead: face(c.name), title: el("span", {}, c.name, " ", flags.some((a) => sameChat(a, c)) && pill("Revisar", "mid")),
        sub: el("span", { class: "one" }, lastLine(d, c)),
        right: el("span", { class: "when" }, fmtTime(c.last.t), el("small", {}, c.app)), onclick: () => openChat(c.key) }))))),
      !found.length && note(q ? "Nada con esa búsqueda." : "Sin mensajes con contacto en este periodo."),
      more && button("Cargar mensajes más antiguos", (e) => busy(e.currentTarget, async () => {
        const next = await ui.loadEvents(d, ["message"], PAGE, { before: events.at(-1).occurred_at });
        more = next.length === PAGE; events = events.concat(next); chats = groupByContact(events); paintChips(); paint();
      }), { kind: "sec" }),
      old.length > 0 && !q && button("Ver texto de pantalla de la versión anterior", () => openOld(old), { kind: "text" }),
    ].filter(Boolean));
  };
  const back = () => ui.go("mensajes");
  const openChat = (key) => {
    const c = chats.find((x) => x.key === key);
    if (!c) return back();
    ui.detail(c.name, back, "mensajes", async () => {
      requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight)); // lo último queda a la vista
      return [note(c.app), ...byDay(c.messages).reverse().flatMap(({ day, messages }) => [el("h2", { class: "daysep" }, fmtDay(day)),
        ...messages.map((m) => el("div", { class: "bubble" + (m.out ? " out" : "") }, el("p", {}, m.text),
          el("span", {}, `${m.out ? d.child_name + " · " : m.from !== c.name ? m.from + " · " : ""}${m.approx ? "visto " : ""}${fmtTime(m.t)}`)))]),
      note("Cada mensaje sale una sola vez. Van cifrados: solo los adultos de la familia los pueden leer.")];
    });
  };
  const openOld = (old) => ui.detail("Texto de pantalla", back, "mensajes", async () => [
    note("La versión anterior de Chaski guardaba todo el texto de la pantalla, sin decir de qué contacto era."),
    card(el("div", { class: "list" }, old.map((o) => el("div", {}, el("div", { class: "s" }, `${fmt(o.t)} · ${o.app}`), el("p", { class: "msgline" }, o.lines.join("\n"))))))]);

  if (want) {
    const c = want.key ? chats.find((x) => x.key === want.key) : chats.find((x) => sameChat(want.alert, x));
    if (c) { queueMicrotask(() => openChat(c.key)); return []; }
    if (want.alert) { search.value = want.alert.from; toast("No encontré ese chat exacto. Te dejo la búsqueda."); }
  }
  paintChips(); paint();
  return [el("div", { class: "search" }, icon("search", 20), search), chips, list];
}

// ---------- uso: apps y sitios ----------
/** at: { day, part: "apps" | "sitios" } */
export function usageView(ui, d, at = {}) {
  const day = at.day || shift(0), part = at.part || "apps";
  const move = (n) => { const x = new Date(day + "T12:00:00"); x.setDate(x.getDate() + n); return dayKey(x); };
  const step = (n, ico, label, off) => el("button", { type: "button", class: "iconbtn", "aria-label": label, disabled: off, onclick: () => ui.go("uso", { day: move(n), part }) }, icon(ico, 20));
  const head = ui.sectionHead("Uso", el("div", { class: "stepper" }, step(-1, "back", "Día anterior", day <= shift(-6)), el("b", {}, shortDay(day)), step(1, "next", "Día siguiente", day >= shift(0))));
  const tabs = el("div", { class: "seg-tabs" }, [["apps", "Apps"], ["sitios", "Sitios"]].map(([id, label]) =>
    el("button", { type: "button", "aria-current": id === part && "true", onclick: () => ui.go("uso", { day, part: id }) }, label)));
  return ui.open({ head: [head, tabs], tab: "uso" }, () => (part === "apps" ? appsOfDay(ui, d, day) : sitesOfDay(ui, d, day)));
}

async function appsOfDay(ui, d, day) {
  const start = new Date(day + "T00:00:00"), end = new Date(start);
  end.setDate(end.getDate() + 1); end.setHours(12); // lo usado sin internet puede llegar horas después
  const today = day === shift(0);
  const [labels, events, extras, { data: pol }] = await Promise.all([ui.loadLabels(d),
    ui.loadEvents(d, ["app"], 500, { after: start.toISOString(), before: end.toISOString() }), loadExtras(ui, d),
    ui.sb.from("policies").select("limits").eq("device_id", d.id).single()]);
  const apps = usageOfDay(events, day, labels);
  if (!apps.length) return [card(item({ lead: tile(icon("clock")), title: "Sin datos de uso este día", sub: today ? "Se actualiza cada 15 minutos." : undefined }))];
  const colors = appColors(apps.map((a) => a.pkg)), total = apps.reduce((n, a) => n + a.seconds, 0), bands = modeBands(d.modes, day);
  // Los límites son los de ahora: en días pasados pudieron ser otros, así que solo se comparan con hoy.
  const limit = today ? limitToday(pol?.limits, extras, day) : null;
  return [
    card(el("div", { class: "ends" }, el("div", {}, el("div", { class: "s" }, today ? "Total de hoy" : "Total del día"), el("div", { class: "big" }, fmtLong(total))), limit != null && el("div", { class: "of muted" }, "de " + fmtLong(limit))),
      limit != null && bar(total, limit), limit != null && el("b", { class: "small" }, total >= limit ? "Se acabó su tiempo de hoy" : `Le quedan unos ${fmtLong(limit - total)}`),
      ribbon({ segs: apps.flatMap((a) => toSegs(a.ranges, colors[a.pkg][0])), bands, now: today ? minuteOf(Date.now()) : null, label: "Todas las apps a lo largo del día" }), legend(bands)),
    apps.some((a) => a.approx) && note("Las horas con ≈ son aproximadas: las mandó una versión anterior de Chaski, que también contaba tiempo con la pantalla apagada."),
    card(el("div", { class: "list" }, apps.map((a) => {
      const lim = today ? limitToday(pol?.limits, extras, day, a.pkg) : null;
      const hours = a.ranges.map((r) => `${fmtTime(r.from)} a ${fmtTime(r.to)}`).join(" · ");
      return el("div", { class: "stack" }, el("div", { class: "item" }, appTile(a.name, colors[a.pkg][0]),
        el("div", { class: "grow" }, el("div", { class: "ends" }, el("span", { class: "t" }, a.name), el("b", { class: "nums" }, fmtLong(a.seconds))),
          el("div", { class: "s" }, (a.approx ? "≈ " : "") + hours),
          lim != null && el("div", { class: "s" }, el("b", {}, a.seconds >= lim ? `Se acabó su límite de ${fmtLong(lim)}` : `Límite ${fmtLong(lim)}, le quedan unos ${fmtLong(lim - a.seconds)}`)))),
        ribbon({ segs: toSegs(a.ranges, colors[a.pkg][0]), axis: false, thin: true, label: `${a.name}: ${hours}` }));
    }))),
  ];
}

async function sitesOfDay(ui, d, day) {
  const start = new Date(day + "T00:00:00"), end = new Date(start); end.setDate(end.getDate() + 1);
  const evs = await ui.loadEvents(d, ["web"], 500, { after: start.toISOString(), before: end.toISOString() });
  const rows = evs.map((e) => {
    const s = describeSite(e.p?.url || "?");
    return el("details", {}, el("summary", { class: "item" }, face(s.host.split(".").sort((a, b) => b.length - a.length)[0]), el("div", { class: "grow" }, el("div", { class: "t" }, s.host), s.text && el("div", { class: "s one" }, s.text)),
      el("span", { class: "when" }, fmtTime(e.occurred_at))), el("div", { class: "more" }, el("p", { class: "msgline small" }, e.p?.url || "No se pudo leer")));
  });
  return [
    rows.length ? card(el("div", { class: "list" }, rows)) : card(item({ lead: tile(icon("globe")), title: "Sin sitios visitados este día" })),
    card(el("div", { class: "list" }, item({ lead: tile(icon("lock"), "tint"), title: "Filtro de adultos", sub: "Bloquea los sitios para adultos en Chrome" }),
      item({ lead: tile(icon("globe")), title: "Sitios bloqueados", sub: "Agregar o quitar", onclick: () => ui.go("reglas", "sitios") }))),
  ];
}
