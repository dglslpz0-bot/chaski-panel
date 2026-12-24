// Hoy: lo que un papá quiere saber de un vistazo.
import { usageOfDay, groupByContact, dayKey, nextMode, modeBands, limitToday, placeAt, pendingTasks, versionAtLeast } from "./history.js";
import { el, icon, button, card, tile, item, bar, ribbon, legend, toSegs, appColors, face, fmtTime, fmtHm, fmtLong, ago, daysText, modeLook, minuteOf, busy } from "./kit.js";
import { loadPrivate, loadExtras, mapView } from "./extras.js";
import { alertTitle, isPossible, whenText, lastLine } from "./views.js";
import { NEEDS } from "./rules.js";

export async function todayView(ui, d) {
  const today = dayKey(new Date()), start = new Date(today + "T00:00:00").toISOString();
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const [events, labels, extras, { data: pol, error }, alerts, status, places, messages, priv] = await Promise.all([
    ui.loadEvents(d, ["app"], 500, { after: start }), ui.loadLabels(d), loadExtras(ui, d),
    ui.sb.from("policies").select("limits").eq("device_id", d.id).single(),
    ui.loadEvents(d, ["alert"], 40, { after: dayAgo }), ui.loadEvents(d, ["status"], 200, { after: start }),
    ui.loadEvents(d, ["location"], 1), ui.loadEvents(d, ["message"], 60), loadPrivate(ui, d),
  ]);
  if (error) throw error;

  const apps = usageOfDay(events, today, labels), colors = appColors(apps.map((a) => a.pkg));
  const used = apps.reduce((n, a) => n + a.seconds, 0), limit = limitToday(pol.limits, extras, today);
  const bands = modeBands(d.modes, today);
  const hero = el("section", { class: "hero" },
    el("div", { class: "ends" }, el("div", {}, el("div", { class: "muted small" }, "Uso de hoy"), el("div", { class: "big" }, used ? fmtLong(used) : "Nada todavía")),
      limit != null && el("div", { class: "of muted" }, "de " + fmtLong(limit))),
    limit != null && bar(used, limit),
    limit != null && el("div", { class: "ends" }, el("b", {}, used >= limit ? "Se acabó su tiempo de hoy" : `Le quedan unos ${fmtLong(limit - used)}`),
      button("Dar más tiempo", () => ui.go("reglas", "limites"), { kind: "text" })),
    ribbon({ segs: apps.flatMap((a) => toSegs(a.ranges, colors[a.pkg][1])), bands, now: minuteOf(Date.now()),
      label: apps.length ? "A qué horas usó el celular hoy: " + apps.map((a) => `${a.name}, ${fmtLong(a.seconds)}`).join("; ") : "Hoy no ha usado el celular" }),
    legend(bands));

  const wrong = new Set(priv.errors.map((x) => x.id)), open = alerts.filter((e) => !wrong.has(e.id));
  const worst = open.find((e) => e.severity === "critical" && !isPossible(e)) || open.find((e) => e.severity !== "info");
  const urgent = worst?.severity === "critical" && !isPossible(worst);
  const tasks = pendingTasks(status, extras, today);
  const last = places.find((e) => e.p?.lat != null), place = last && placeAt(priv.places, last.p.lat, last.p.lng);
  const chats = groupByContact(messages).slice(0, 2);

  return [
    d.locked && el("section", { class: "card soft-sun" }, item({ lead: tile(icon("pause"), "ink"), title: "El celular está en pausa", sub: "Solo sirve para llamadas" }), ui.lockButton(d)),
    hero,
    worst && el("section", { class: "card " + (urgent ? "soft-urgent" : "soft-sun") }, item({ lead: tile(icon("bell"), urgent ? "urgent" : "sun"), title: alertTitle(worst),
      sub: `${worst.p?.app ? worst.p.app + " · " : ""}${whenText(worst.occurred_at)}. ${urgent ? "Hablalo hoy." : "Vale la pena revisarlo."}`, onclick: () => ui.go("alertas") })),
    (!d.accessibility_ok || !d.notifications_ok) && el("section", { class: "card soft-urgent" }, item({ lead: tile(icon("alert"), "urgent"),
      title: !d.accessibility_ok ? "La revisión de pantalla está apagada" : "Los mensajes están apagados",
      sub: `En su celular, abrí Chaski y tocá "Completar la configuración".` })),
    card(el("div", { class: "list" },
      tasks.length > 0 && item({ lead: tile(icon("check"), "tint"), title: `Dice que ya hizo: ${tasks[0].title}`, sub: tasks.length > 1 ? `Y ${tasks.length - 1} más por aprobar` : `Da ${tasks[0].minutes} minutos`,
        onclick: () => ui.go("reglas", "tareas") }),
      item({ lead: tile(icon("pin")), title: place ? `En ${place.name}` : last ? "Ver dónde está" : "Sin ubicación todavía", sub: last ? `Ubicación de ${ago(last.occurred_at)}` : "Tocá para pedirla", onclick: () => openMap(ui, d) }),
      modeItem(ui, d))),
    el("div", { class: "pair" }, !d.locked && ui.lockButton(d),
      button("Hacer sonar", (e) => busy(e.currentTarget, () => ui.sendCommand(d, "ring")), { kind: "line", ico: "bell" })),
    ui.updateButton(d),
    chats.length > 0 && card(el("div", { class: "ends" }, el("h2", {}, "Últimos mensajes"), button("Ver todos", () => ui.go("mensajes"), { kind: "text" })),
      el("div", { class: "list" }, chats.map((c) => item({ lead: face(c.name), title: c.name, sub: el("span", { class: "one" }, lastLine(d, c)),
        right: el("span", { class: "when" }, whenText(c.last.t)), onclick: () => ui.go("mensajes", { key: c.key }) })))),
  ];
}

const openMap = (ui, d) => ui.detail("Mapa", () => ui.go("hoy"), "hoy", () => mapView(ui, d));

/** El modo que está puesto ahora, o el que sigue. */
function modeItem(ui, d) {
  const open = () => ui.go("reglas", "modos");
  const now = ui.modeNow(d);
  if (now) return item({ lead: tile(icon(modeLook(now.mode).ico), modeLook(now.mode).tone), title: `Modo ${now.mode.name} hasta las ${fmtTime(now.until)}`, sub: "Solo llamadas", onclick: open });
  const next = versionAtLeast(d.app_version, NEEDS) && nextMode(d.modes);
  if (!next) return item({ lead: tile(icon("moon"), "night"), title: "Sin modos encendidos", sub: "Programá Noche o Colegio", onclick: open });
  const m = next.mode;
  return item({ lead: tile(icon(modeLook(m).ico), modeLook(m).tone), title: `Sigue el modo ${m.name}`, sub: `De ${fmtHm(m.from)} a ${fmtHm(m.to)}, solo llamadas. ${daysText(m.days)}.`, onclick: open });
}
