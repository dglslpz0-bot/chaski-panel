// Pantallas de un celular: límites de tiempo, tareas y mapa. Reciben `ui` (ver app.js) y devuelven nodos.
import { usageOfDay, dayKey, limitToday, placeAt, pendingTasks, versionAtLeast } from "./history.js";
import { el, icon, button, card, tile, item, pill, note, busy, toast, field, toggle, isOn, choice, timeSelect, readTime, bar, appColors, appTile, fmt, fmtLong, fmtTime, ago } from "./kit.js";
import { seal, openSealed } from "./crypto.js";

export const NEEDS = "0.3.0"; // versión de la app que entiende estas funciones

// ---------- lugares y tareas: cifrados para el teléfono y para la familia ----------
const PRIVATE_COLS = "private_family,private_device,private_for";

/** { places: [...], tasks: [...], errors: [...] } de un celular. Si el teléfono tiene llave nueva, se lo vuelve a cifrar. */
export async function loadPrivate(ui, d) {
  const { data: pol, error } = await ui.sb.from("policies").select(PRIVATE_COLS).eq("device_id", d.id).single();
  if (error) throw error;
  if (!pol.private_family) return { places: [], tasks: [], errors: [] };
  const data = { places: [], tasks: [], errors: [], ...(await openSealed(ui.state.key, pol.private_family)) };
  if (d.public_key && pol.private_for !== d.public_key) await writePrivate(ui, d, data);
  return data;
}

async function writePrivate(ui, d, data) {
  const { error } = await ui.sb.from("policies").update({
    private_family: await seal(data, ui.state.family.public_key),
    private_device: d.public_key ? await seal(data, d.public_key) : null,
    private_for: d.public_key || null, updated_at: new Date().toISOString(),
  }).eq("device_id", d.id);
  if (error) throw error;
}

/** Lee lo último, aplica el cambio y guarda: así dos adultos no se pisan. */
async function changePrivate(ui, d, change) {
  const data = await loadPrivate(ui, d);
  change(data);
  await writePrivate(ui, d, data);
  return data;
}

/** Marca o desmarca una alerta como error. Va cifrado; el teléfono lo usa para no repetir ese caso. */
export const markError = (ui, d, e, on) => changePrivate(ui, d, (x) => {
  const p = e.p || {};
  x.errors = x.errors.filter((y) => y.id !== e.id);
  if (on) x.errors = [...x.errors, { id: e.id, pkg: p.pkg || "", case: p.case || "", sig: p.sig || "", at: Date.now() }].slice(-150);
});

export const notReady = (d, what) => !versionAtLeast(d.app_version, NEEDS) &&
  el("div", { class: "card soft-urgent" }, `Este celular tiene Chaski ${d.app_version || "?"}. ${what} cuando tenga la versión ${NEEDS}.`);

/** Minutos extra que se dieron hoy: [{ minutes, day, package?, task? }] */
export async function loadExtras(ui, d) {
  const { data, error } = await ui.sb.from("commands").select("args").eq("device_id", d.id).eq("type", "add_time").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return data.map((c) => c.args).filter((a) => a?.day === dayKey(new Date()));
}

// ---------- límites de tiempo ----------
export async function limitsView(ui, d) {
  const today = dayKey(new Date());
  const [{ data: pol, error }, labels, events, extras] = await Promise.all([
    ui.sb.from("policies").select("limits").eq("device_id", d.id).single(), ui.loadLabels(d),
    ui.loadEvents(d, ["app"], 500, { after: new Date(today + "T00:00:00").toISOString() }), loadExtras(ui, d),
  ]);
  if (error) throw error;
  const limits = pol.limits || {}, name = (p) => labels[p] || p;
  const used = usageOfDay(events, today, labels), usedOf = (p) => used.find((a) => a.pkg === p)?.seconds || 0;
  const total = used.reduce((n, a) => n + a.seconds, 0), max = limitToday(limits, extras, today);
  const colors = appColors((limits.apps || []).map((a) => a.package));
  const status = (use, lim) => (use >= lim ? "Se acabó por hoy" : `Le quedan unos ${fmtLong(lim - use)}`);

  const week = timeSelect("lim-week", limits.total?.week), weekend = timeSelect("lim-weekend", limits.total?.weekend);
  const rows = [], list = el("div", { class: "list" });
  const addRow = (a) => {
    const id = "lim-" + Date.now() + "-" + rows.length;
    const w = timeSelect(id + "-w", a.week), e = timeSelect(id + "-e", a.weekend);
    const known = Object.entries(labels).filter(([p]) => !(limits.apps || []).some((x) => x.package === p)).sort((x, y) => x[1].localeCompare(y[1]));
    const app = !a.package && el("select", { id: id + "-app" }, el("option", { value: "" }, "Elegí una app"), known.map(([p, n]) => el("option", { value: p }, n)));
    const lim = a.package ? limitToday(limits, extras, today, a.package) : null, use = usedOf(a.package);
    const row = { read: () => ({ package: a.package || app.value, week: readTime(w), weekend: readTime(e) }) };
    const drop = button("Quitar", () => { rows.splice(rows.indexOf(row), 1); node.remove(); }, { kind: "text quiet" });
    const node = el("div", { class: "stack" },
      a.package ? item({ lead: appTile(name(a.package), colors[a.package][0]), title: name(a.package), sub: `Hoy ${fmtLong(use)}${lim != null ? ". " + status(use, lim) : ""}`, right: drop }) : el("div", { class: "item" }, field("App", app), drop),
      lim != null && bar(use, lim, colors[a.package][0]),
      el("div", { class: "two" }, field("Lunes a viernes", w), field("Fin de semana", e)));
    rows.push(row); list.append(node);
  };
  (limits.apps || []).forEach(addRow);

  const give = el("select", { id: "give" }, el("option", { value: "" }, "Todo el teléfono"), (limits.apps || []).map((a) => el("option", { value: a.package }, name(a.package))));
  return [
    notReady(d, "Los límites empiezan a funcionar"),
    card(el("div", { class: "ends" }, el("div", {}, el("div", { class: "s" }, "Hoy lleva"), el("div", { class: "big" }, total ? fmtLong(total) : "Nada todavía")), max != null && el("div", { class: "of muted" }, "de " + fmtLong(max))),
      max != null && bar(total, max), max != null && el("b", { class: "small" }, status(total, max)),
      (limits.total || limits.apps?.length > 0) && el("div", { class: "stack" }, el("h3", {}, "Dar más tiempo hoy"),
        limits.apps?.length > 0 && field("Para", give),
        el("div", { class: "pick" }, [15, 30, 60].map((m) => button(`+${m} min`, (e) => busy(e.currentTarget, async () => {
          await ui.sendCommand(d, "add_time", { minutes: m, day: dayKey(new Date()), ...(give.value && { package: give.value }) }); ui.go("reglas", "limites");
        }))))),
      el("p", { class: "s" }, "Se actualiza cada 15 minutos.")),
    el("form", { class: "stack", onsubmit: (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const t = { week: readTime(week), weekend: readTime(weekend) };
        if ([t.week, t.weekend].some((v) => v != null && v < 15)) throw new Error("El límite total tiene que ser de 15 minutos o más. Para cortar todo, usá Pausar.");
        const apps = rows.map((r) => r.read()).filter((a) => a.week != null || a.weekend != null);
        if (apps.some((a) => !a.package)) throw new Error("Falta elegir la app de un límite.");
        if (new Set(apps.map((a) => a.package)).size < apps.length) throw new Error("Hay una app repetida.");
        const { error: err } = await ui.sb.from("policies").update({
          limits: { total: t.week == null && t.weekend == null ? null : t, apps }, updated_at: new Date().toISOString() }).eq("device_id", d.id);
        if (err) throw err;
        toast("Límites guardados. Llegan al teléfono en menos de un minuto."); ui.go("reglas", "limites");
      });
    } },
      card(el("h2", {}, "Tiempo total por día"), el("div", { class: "two" }, field("Lunes a viernes", week), field("Fin de semana", weekend)),
        el("p", { class: "s" }, `Al acabarse queda solo para llamadas hasta la medianoche. ${d.child_name} ve cuánto le queda y recibe aviso 15 y 5 minutos antes.`)),
      card(el("h2", {}, "Por app"), list, button("Agregar una app", () => addRow({}), { kind: "sec", ico: "plus" })),
      el("button", { type: "submit" }, "Guardar límites")),
  ];
}

// ---------- tareas que dan minutos ----------
export async function tasksView(ui, d) {
  const today = dayKey(new Date()), again = () => ui.go("reglas", "tareas");
  const [data, events, extras, { data: pol }] = await Promise.all([
    loadPrivate(ui, d), ui.loadEvents(d, ["status"], 200, { after: new Date(today + "T00:00:00").toISOString() }), loadExtras(ui, d),
    ui.sb.from("policies").select("limits").eq("device_id", d.id).single(),
  ]);
  const pending = pendingTasks(events, extras, today);
  const title = el("input", { id: "task-title", maxlength: 80, placeholder: "Lavar los platos" });
  const mins = choice([[10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "60 min"]], 15, { label: "Minutos que da" });
  return [
    notReady(d, "Las tareas le aparecen a tu hijo"),
    ...pending.map((p) => el("section", { class: "card soft-sun" }, el("div", {}, pill("Por aprobar", "sun")), el("h2", {}, p.title),
      el("p", {}, `${d.child_name} dice que ya la hizo. Vale ${p.minutes} minutos más por hoy.`),
      button(`Aprobar y dar ${p.minutes} min`, (e) => busy(e.currentTarget, async () => {
        await ui.sendCommand(d, "add_time", { minutes: p.minutes, day: today, task: p.task }); again();
      })))),
    !pol?.limits?.total && card(item({ lead: tile(icon("clock"), "sun"), title: "Falta un tiempo total por día", sub: "Los minutos que ganan las tareas se suman a ese tiempo.", onclick: () => ui.go("reglas", "limites") })),
    card(el("h2", {}, `Tareas de ${d.child_name}`), data.tasks.length ? el("div", { class: "list" }, data.tasks.map((t) => item({ title: t.title, sub: `Da ${t.minutes} min`,
      right: button("Quitar", (e) => busy(e.currentTarget, async () => {
        await changePrivate(ui, d, (x) => { x.tasks = x.tasks.filter((y) => y.id !== t.id); }); again();
      }), { kind: "text quiet", "aria-label": "Quitar " + t.title }) }))) : el("p", { class: "s" }, "Todavía no hay ninguna.")),
    el("form", { class: "card", onsubmit: (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const t = title.value.trim();
        if (!t) throw new Error("Escribí la tarea.");
        await changePrivate(ui, d, (x) => {
          if (x.tasks.length >= 20) throw new Error("Hay un máximo de 20 tareas.");
          x.tasks.push({ id: crypto.randomUUID(), title: t, minutes: mins.value });
        });
        toast("Tarea agregada."); again();
      });
    } }, el("h2", {}, "Agregar una tarea"), field("Tarea", title), mins.node, el("button", { type: "submit" }, "Agregar")),
    note("Los minutos se suman solo cuando vos aprobás."),
  ];
}

// ---------- mapa y lugares ----------
let leaflet = null;
async function loadLeaflet() {
  if (!leaflet) {
    document.head.append(el("link", { rel: "stylesheet", href: "leaflet/leaflet.css" }));
    leaflet = await import("./leaflet/leaflet-src.esm.js");
  }
  return leaflet;
}
const INK = "#13233A", TEAL = "#12695F", URGENT = "#C43E20";

/** Mapa con los lugares guardados. Los nombres entran como nodo de texto: Leaflet lee las cadenas como HTML. */
function baseMap(L, places) {
  const node = el("div", { class: "map", role: "region", "aria-label": "Mapa" });
  const map = L.map(node);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© colaboradores de OpenStreetMap" }).addTo(map);
  places.forEach((p) => L.circle([p.lat, p.lng], { radius: p.radius, color: INK, weight: 2 }).bindTooltip(el("span", {}, p.name), { permanent: true }).addTo(map));
  requestAnimationFrame(() => map.invalidateSize());
  return { node, map };
}

export async function mapView(ui, d) {
  const again = () => ui.detail("Mapa", () => ui.go("hoy"), "hoy", () => mapView(ui, d));
  const [data, events, L] = await Promise.all([loadPrivate(ui, d), ui.loadEvents(d, ["location"], 150), loadLeaflet()]);
  const points = events.filter((e) => e.p?.lat != null), last = points[0];
  const { node, map } = baseMap(L, data.places);
  const dayAgo = Date.now() - 86400000;
  const trail = points.filter((e) => new Date(e.occurred_at) > dayAgo).map((e) => [e.p.lat, e.p.lng]);
  if (trail.length > 1) L.polyline(trail, { color: TEAL, weight: 4, opacity: 0.6 }).addTo(map);
  if (last) {
    L.circle([last.p.lat, last.p.lng], { radius: last.p.acc || 0, color: URGENT, weight: 1, fillOpacity: 0.1 }).addTo(map);
    L.circleMarker([last.p.lat, last.p.lng], { radius: 10, color: "#fff", weight: 4, fillColor: URGENT, fillOpacity: 1 }).addTo(map);
  }
  const center = last ? [last.p.lat, last.p.lng] : data.places[0] ? [data.places[0].lat, data.places[0].lng] : null;
  map.setView(center || [14.62, -90.52], center ? 15 : 7);
  const look = (lat, lng) => { map.setView([lat, lng], 17); node.scrollIntoView({ block: "center" }); };

  const here = last && placeAt(data.places, last.p.lat, last.p.lng);
  const today = dayKey(new Date());
  const moves = points.filter((e) => e.p.place).slice(0, 30), other = points.filter((e) => !e.p.place).slice(0, 40);
  const when = (t) => (dayKey(t) === today ? fmtTime(t) : fmt(t));
  return [
    node,
    card(item({ lead: tile(icon("pin"), "urgent"), title: here ? `En ${here.name}` : last ? "Fuera de los lugares guardados" : "Sin ubicación todavía",
      sub: last ? `${ago(last.occurred_at)[0].toUpperCase() + ago(last.occurred_at).slice(1)}, a ${Math.round(last.p.acc || 0)} metros de precisión` : "Pedila y llega en menos de un minuto" }),
      el("div", { class: "pair" }, button("Actualizar", (e) => busy(e.currentTarget, () => ui.sendCommand(d, "locate"))),
        button("Hacer sonar", (e) => busy(e.currentTarget, () => ui.sendCommand(d, "ring")), { kind: "line", ico: "bell" }))),
    notReady(d, "Los avisos de llegada empiezan a funcionar"),
    card(el("h2", {}, "Lugares"),
      data.places.length ? el("div", { class: "list" }, data.places.map((p) => el("div", { class: "item" },
        item({ lead: tile(icon("pin")), title: p.name, sub: noticeText(p), right: null, onclick: () => look(p.lat, p.lng) }),
        button("Quitar", (e) => busy(e.currentTarget, async () => {
          await changePrivate(ui, d, (x) => { x.places = x.places.filter((y) => y.id !== p.id); }); again();
        }), { kind: "text quiet", "aria-label": "Quitar " + p.name })))) : el("p", { class: "s" }, "Guardá la casa o el colegio y te avisamos cuando llegue o salga."),
      button("Agregar un lugar", () => newPlace(ui, d, data.places, center, again), { kind: "sec", ico: "plus" })),
    moves.length > 0 && card(el("h2", {}, "Llegadas y salidas"), el("div", { class: "list" }, moves.map((e) =>
      item({ title: `${e.p.event === "leave" ? "Salió de" : "Llegó a"} ${e.p.place}`, sub: when(e.occurred_at), onclick: () => look(e.p.lat, e.p.lng) })))),
    other.length > 0 && el("details", { class: "card" }, el("summary", { class: "item" }, el("div", { class: "grow" }, el("div", { class: "t" }, "Todas las ubicaciones"), el("div", { class: "s" }, "Una cada 15 minutos")), el("span", { class: "chev" }, icon("down", 18))),
      el("div", { class: "more" }, el("div", { class: "list" }, other.map((e) => item({ title: when(e.occurred_at), onclick: () => look(e.p.lat, e.p.lng) }))))),
  ];
}
const noticeText = (p) => (p.arrive && p.leave ? "Te avisa cuando llega y cuando sale" : p.arrive ? "Te avisa cuando llega" : p.leave ? "Te avisa cuando sale" : "Sin aviso");

function newPlace(ui, d, places, center, back) {
  ui.detail("Lugar nuevo", back, "hoy", async () => {
    const L = await loadLeaflet(), { node, map } = baseMap(L, places);
    let at = center || [14.62, -90.52], radius = 150;
    map.setView(at, center ? 16 : 7);
    const draft = L.circle(at, { radius, color: URGENT, dashArray: "6" }).addTo(map), dot = L.circleMarker(at, { radius: 6, color: "#fff", weight: 2, fillColor: URGENT, fillOpacity: 1 }).addTo(map);
    let chosen = !!center;
    map.on("click", (e) => { at = [e.latlng.lat, e.latlng.lng]; chosen = true; draft.setLatLng(at); dot.setLatLng(at); });
    const name = el("input", { id: "pl-name", maxlength: 40, placeholder: "Casa, Colegio, Abuela" });
    const size = choice([[100, "100 m"], [150, "150 m"], [250, "250 m"], [500, "500 m"], [1000, "1 km"]], radius, { label: "Tamaño del círculo", onpick: (r) => { radius = r; draft.setRadius(r); } });
    const arrive = toggle(true, "Avisarme cuando llegue"), leave = toggle(true, "Avisarme cuando salga");
    return [note("Tocá el mapa donde queda el lugar."), node,
      el("form", { class: "stack", onsubmit: (e) => {
        e.preventDefault();
        busy(e.submitter, async () => {
          if (!chosen) throw new Error("Tocá el mapa para marcar el lugar.");
          if (!name.value.trim()) throw new Error("Poné un nombre al lugar.");
          await changePrivate(ui, d, (x) => {
            if (x.places.length >= 20) throw new Error("Hay un máximo de 20 lugares.");
            x.places.push({ id: crypto.randomUUID(), name: name.value.trim(), lat: at[0], lng: at[1], radius, arrive: isOn(arrive), leave: isOn(leave) });
          });
          toast("Lugar guardado."); back();
        });
      } }, card(field("Nombre", name), el("div", {}, el("label", {}, "Tamaño del círculo"), size.node)),
        card(el("div", { class: "list" }, item({ title: "Avisarme cuando llegue", right: arrive }), item({ title: "Avisarme cuando salga", right: leave }))),
        el("button", { type: "submit" }, "Guardar lugar"))];
  });
}
