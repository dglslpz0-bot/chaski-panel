// Alertas, mensajes por contacto y uso de apps y sitios.
import { groupByContact, byDay, legacyScreenText, usageOfDay, dayKey, modeBands, limitToday, sameChat, matches, describeSite } from "./history.js";
import { el, icon, button, card, tile, item, pill, note, busy, toast, choice, face, bar, ribbon, legend, toSegs, appColors, appTile, fmt, fmtTime, fmtLong, minuteOf } from "./kit.js";
import { loadExtras, loadPrivate, markError } from "./extras.js";
import { safeLink, sureText, sureOf } from "./history.js";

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
const isImage = (e) => /^imagen/.test(e.p?.type || "");
const TITLES = { imagen_explicita: "Imagen para adultos en pantalla", imagen_sugerente: "Posible imagen sugerente",
  texto: "Palabras o búsqueda sexual", riesgo: "Alguien le pide fotos, secretos o verse",
  amenaza: "Amenaza, chantaje o lo animan a hacerse daño", acoso: "Posible acoso", insulto: "Malas palabras o insultos" };
/** La IA duda, o la alerta es de una versión que avisaba con una sola captura. */
export const isPossible = (e) => isImage(e) && e.p.level !== "segura";
export const alertTitle = (e) => e.p?.type === "imagen_explicita" && isPossible(e) ? "Posible imagen para adultos"
  : e.p?.app_notice ? "Palabra sexual en un aviso de " + (e.p.app || "una app") : TITLES[e.p?.type] || "Alerta";
const ADVICE = {
  riesgo: "Hablá con tu hijo con calma y sin regañar: no está en problemas. No borren nada, guardá capturas. Si es un adulto o un desconocido, bloquealo y denuncialo ante el Ministerio Público.",
  amenaza: "Hablalo hoy mismo con tu hijo. Si lo chantajean con fotos, no paguen ni manden nada: guardá las pruebas y denuncialo. Si lo animan a hacerse daño, buscá apoyo del colegio o de un profesional.",
  acoso: "Preguntale cómo se siente en ese grupo. Si se repite, guardá capturas y hablalo con el colegio.",
  insulto: "Es común entre amigos a esta edad. Si se vuelve frecuente o es contra él, vale la pena platicar sobre respeto.",
};
export async function alertsView(ui, d) {
  // Los avisos del celular son más frecuentes: van aparte para que no desplacen a las alertas.
  const [alerts, all, priv] = await Promise.all([ui.loadEvents(d, ["alert"]), ui.loadEvents(d, ["status"]), loadPrivate(ui, d)]);
  const wrong = new Set(priv.errors.map((x) => x.id)), notif = {};
  const status = all.filter((e) => { const m = /^notif_(opened|dismissed)$/.exec(e.p?.event || ""); if (m) notif[e.p.nid] = m[1]; return !m; });
  for (const e of alerts) { e.wrong = wrong.has(e.id); e.notif = notif[e.p?.nid]; }
  const ok = alerts.filter((e) => !e.wrong), maybe = (e) => e.severity === "critical" && isPossible(e);
  const urgent = ok.filter((e) => e.severity === "critical" && !maybe(e)), review = ok.filter((e) => e.severity === "warning" || maybe(e));
  const info = ok.filter((e) => e.severity === "info"), errors = alerts.filter((e) => e.wrong);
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
    list("Marcadas como error", errors.map((e) => alertRow(ui, d, e, "plain")), 3),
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
    el("div", { class: "grow" }, el("div", { class: "t" }, alertTitle(e)), el("div", { class: "s one" }, [whenText(e.occurred_at), e.p?.app, e.p?.from || e.p?.who || e.p?.site].filter(Boolean).join(" · "))), el("span", { class: "chev" }, icon("down", 18))),
  el("div", { class: "more" }, ...alertBody(ui, d, e)));
}

function alertBody(ui, d, e) {
  const p = e.p || {};
  const who = isImage(e) ? null : p.typed_by_child === true ? `Lo escribió ${d.child_name}` : p.from ? `De: ${p.from}` : p.typed_by_child === false ? `Lo recibió ${d.child_name}` : null;
  return [
    who && el("div", { class: "s" }, who),
    ...(isImage(e) ? imageFacts(d, e) : [p.source === "notification" && el("div", { class: "s" }, notifText(d, e))]),
    p.thumb && el("img", { class: "thumb", alt: "Miniatura difuminada de la pantalla", src: "data:image/jpeg;base64," + p.thumb }),
    p.text && el("div", { class: "quote" }, p.text),
    p.term && el("div", { class: "s" }, "Lo que se detectó: ", el("b", {}, p.term)),
    ADVICE[p.type] && el("div", { class: "advice" }, icon("heart", 20), el("div", {}, el("b", {}, "Qué hacer"), el("div", {}, ADVICE[p.type]))),
    p.screen_text && el("div", { class: "stack" }, el("div", { class: "s" }, "Texto que se veía en la pantalla:"), el("div", { class: "quote" }, p.screen_text)),
    p.url && linkBox(p),
    (isImage(e) || p.type === "texto" || p.type === "acoso") && errorButton(ui, d, e),
    p.from && button("Ver la conversación", () => ui.go("mensajes", { alert: p })),
  ].filter(Boolean);
}

/** Si solo llegó la notificación o si la abrió, cuando el celular lo pudo saber. */
const notifText = (d, e) => (e.p.app_notice ? "Fue un aviso de la app, no un mensaje de alguien. " : "Llegó como notificación. ") +
  (e.notif === "opened" ? `${d.child_name} la abrió.` : e.notif === "dismissed" ? `${d.child_name} la descartó sin abrirla.` : "No sabemos si la abrió.");

const PLACES = { llamada: "Durante una llamada o videollamada", web: "En una página web", chat: "En un chat", app: "Dentro de la app" };

/** Todo lo que ayuda a entender una imagen sin verla. Solo dice lo que el celular pudo leer. */
function imageFacts(d, e) {
  const p = e.p, facts = [["Qué tan segura está la IA", sureText(sureOf(p))]];
  if (!p.place) return [factList(facts), el("p", { class: "s" }, `Esta alerta es de una versión anterior de Chaski, que avisaba con una sola captura y no guardaba más detalle. Puede ser un error.`)];
  const n = p.notice;
  facts.push(["Dónde", p.place === "llamada" && p.video ? "Durante una videollamada" : PLACES[p.place] || p.app],
    p.place === "web" ? ["Página", [p.page_title, p.site].filter(Boolean).join(" · ") || "No se pudo leer"]
      : [p.place === "app" ? "Cuenta" : "Con quién", p.who || "No se pudo leer"],
    ["Cuánto tiempo", `${p.seconds < 60 ? `${p.seconds} segundos` : fmtLong(p.seconds)}, desde las ${fmtTime(p.since)} (${p.frames} revisiones)`]);
  if (p.covered) facts.push(["Notificación", n ? `Había una encima: ${n.app}, ${n.title}${n.text ? ": " + n.text : ""}. Pudo ser eso lo que se detectó.` : "La cortina de notificaciones estaba abierta o había una encima."]);
  return [factList(facts)];
}
const factList = (facts) => el("dl", { class: "facts" }, facts.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));

/** El enlace no se carga solo: se copia o se abre cuando el papá lo toca. */
function linkBox(p) {
  const url = safeLink(p.url);
  if (!url) return null;
  const label = p.place === "app" ? "Perfil de la cuenta" : p.url_whole ? "Enlace de la página" : "Sitio (el navegador no mostró el enlace completo)";
  return el("div", { class: "stack" }, el("div", { class: "s" }, label), el("div", { class: "quote link" }, url),
    el("div", { class: "pair" }, button("Copiar", async () => {
      try { await navigator.clipboard.writeText(url); toast("Enlace copiado."); } catch { toast("No se pudo copiar. Mantené presionado el enlace."); }
    }, { kind: "sec" }), el("a", { class: "btn line", href: url, target: "_blank", rel: "noopener noreferrer nofollow", referrerpolicy: "no-referrer" }, "Abrir")),
    el("p", { class: "s" }, "Si lo que aparece es de un menor de edad, no lo guardés ni lo compartás: denuncialo."));
}

function errorButton(ui, d, e) {
  if (e.wrong) return button("Ya no es error", (ev) => busy(ev.currentTarget, async () => { await markError(ui, d, e, false); ui.go("alertas"); }), { kind: "text" });
  return button("Fue un error", (ev) => busy(ev.currentTarget, async () => {
    await markError(ui, d, e, true);
    toast(!e.p.sig && !e.p.case ? "Marcada como error."
      : isImage(e) ? "Marcada. Con esa pantalla o ese contacto vamos a ser más exigentes, sin dejar de revisar."
      : "Marcada. Esa palabra de esa persona ya no te va a avisar.");
    ui.go("alertas");
  }), { kind: "line" });
}

const SHIELDS = { accessibility: "Se apagó la revisión de pantalla. Sin ella no se bloquean apps ni sitios.", notifications: "Se apagó la lectura de mensajes.",
  dns: "Se quitó el filtro de sitios para adultos (DNS privado).", no_vpn: "Se conectó una VPN, que se salta el filtro de sitios.", admin: "Se quitó el permiso que dificulta desinstalar Chaski." };

function statusText({ event: ev, title, minutes, what }) {
  if (ev === "shield_off") return SHIELDS[what] || "Se apagó una protección de Chaski.";
  if (ev === "task_done") return `Tu hijo dice que ya hizo: ${title}. Aprobala en Tareas para darle ${minutes} minutos.`;
  return ({ paired: "El celular se enlazó y aceptó el consentimiento.", accessibility_on: "La revisión de pantalla se encendió.",
    updated: "Chaski se actualizó en el celular.", update_none: "El celular ya tiene la última versión de Chaski.",
    remove_try: "Abrió la pantalla para quitar o apagar Chaski. La cerramos.", update_waiting: "La actualización espera un toque en el celular: abrí el aviso de Chaski y tocá Actualizar.",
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
