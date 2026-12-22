// Reglas: modos con horario, límites, tareas y qué se puede con cada app.
import { dayKey, modeBands, versionAtLeast } from "./history.js";
import { el, icon, button, card, tile, item, pill, note, busy, toast, field, toggle, isOn, choice, dayPicker, daysText, timeSelect, readTime, ribbon, minuteOf, fmtHm, fmtLong, modeLook, appColors, appTile } from "./kit.js";
import { limitsView, tasksView, NEEDS, notReady } from "./extras.js";
export { NEEDS };

const PARTS = [["modos", "Modos"], ["limites", "Límites"], ["tareas", "Tareas"], ["apps", "Apps"]];

export function rulesView(ui, d, part = "modos") {
  if (part === "sitios") return sitesRule(ui, d);
  const draw = { modos: modesView, limites: limitsView, tareas: tasksView, apps: appsView }[part];
  const tabs = el("div", { class: "seg-tabs" }, PARTS.map(([id, label]) => el("button", { type: "button", "aria-current": id === part && "true", onclick: () => ui.go("reglas", id) }, label)));
  return ui.open({ head: [ui.sectionHead("Reglas"), tabs], tab: "reglas", view: part }, () => draw(ui, d));
}

/** Lee lo último, aplica el cambio y guarda: así dos adultos no se pisan. change devuelve las columnas nuevas. */
async function changePolicy(ui, d, change) {
  const { data: pol, error } = await ui.sb.from("policies").select("modes,blocked_apps,url_blocklist,app_schedules,limits,screen_check").eq("device_id", d.id).single();
  if (error) throw error;
  const next = change(pol);
  const { error: err } = await ui.sb.from("policies").update({ ...next, updated_at: new Date().toISOString() }).eq("device_id", d.id);
  if (err) throw err;
  return next;
}
const SOON = "Llega al teléfono en menos de un minuto.";

// ---------- modos ----------
const TEMPLATES = [
  { id: "noche", name: "Noche", enabled: false, from: "21:00", to: "06:00", days: [1, 2, 3, 4, 5, 6, 7] },
  { id: "colegio", name: "Colegio", enabled: false, from: "07:00", to: "13:00", days: [1, 2, 3, 4, 5] },
];
/** Los guardados, con Noche y Colegio siempre a la vista aunque no se hayan usado. */
const withTemplates = (saved) => [...TEMPLATES.map((t) => saved.find((m) => m.id === t.id) || t), ...saved.filter((m) => !TEMPLATES.some((t) => t.id === m.id))];

/** m con cambios, o null para quitarlo. */
async function saveMode(ui, d, id, m) {
  const { modes } = await changePolicy(ui, d, (pol) => {
    const all = withTemplates(pol.modes || []);
    const i = all.findIndex((x) => x.id === id);
    if (!m) all.splice(i, i < 0 ? 0 : 1); else if (i < 0) all.push(m); else all[i] = m;
    return { modes: all };
  });
  d.modes = modes;
}

async function modesView(ui, d) {
  const { data: pol, error } = await ui.sb.from("policies").select("modes").eq("device_id", d.id).single();
  if (error) throw error;
  d.modes = pol.modes || [];
  const all = withTemplates(d.modes), day = el("div");
  const paintDay = () => day.replaceChildren(ribbon({ bands: modeBands(d.modes, dayKey(new Date())), now: minuteOf(Date.now()),
    label: "Modos de hoy: " + (modeBands(d.modes, dayKey(new Date())).map((b) => b.mode.name).join(", ") || "ninguno") }));
  paintDay();
  return [
    notReady(d, "Los modos empiezan a funcionar"),
    el("div", { class: "stack" }, el("b", { class: "s" }, "Hoy"), day),
    ...all.map((m) => {
      const look = modeLook(m);
      return card(el("div", { class: "item" },
        item({ lead: tile(icon(look.ico, 24), look.tone), title: m.name, sub: `${fmtHm(m.from)} a ${fmtHm(m.to)}. ${daysText(m.days)}, solo llamadas.`, right: null, onclick: () => editMode(ui, d, m), "aria-label": `Editar modo ${m.name}` }),
        toggle(m.enabled, "Modo " + m.name, async (on) => {
          await saveMode(ui, d, m.id, { ...m, enabled: on }); m.enabled = on; paintDay();
          toast(`Modo ${m.name} ${on ? "encendido" : "apagado"}. ${SOON}`);
        })));
    }),
    card(item({ lead: tile(icon("pause", 24), "ink"), title: d.locked ? "En pausa" : ui.modeNow(d) ? "Abrir el celular" : "Pausar ahora",
      sub: d.locked ? "Solo sirve para llamadas" : ui.modeNow(d) ? "Solo por esta vez, el modo vuelve en su próximo horario" : "Solo llamadas hasta que lo quités", right: ui.lockButton(d, "sec") })),
    button("Crear otro modo", () => editMode(ui, d, { id: "m" + Date.now(), name: "", enabled: true, from: "14:00", to: "16:00", days: [1, 2, 3, 4, 5] }, true), { kind: "dash", ico: "plus" }),
    note("Las llamadas, las emergencias y la alarma siempre funcionan. Los modos se cumplen aunque el celular no tenga internet."),
  ];
}

function editMode(ui, d, m, isNew) {
  const back = () => ui.go("reglas", "modos");
  const on = toggle(m.enabled, "Modo encendido");
  const name = el("input", { id: "mode-name", value: m.name, maxlength: 30, placeholder: "Tareas, Cena, Descanso" });
  const from = el("input", { id: "mode-from", type: "time", value: m.from }), to = el("input", { id: "mode-to", type: "time", value: m.to });
  const days = dayPicker(m.days);
  const okRow = (ico, title, sub) => item({ lead: icon(ico), title, sub, right: icon("check") });
  const fixed = TEMPLATES.some((t) => t.id === m.id);
  ui.detail(isNew ? "Modo nuevo" : `Modo ${m.name}`, back, "reglas", async () => [
    el("form", { class: "stack", onsubmit: (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const next = { id: m.id, name: name.value.trim() || "Descanso", enabled: isOn(on), from: from.value, to: to.value, days: days.value };
        if (!next.from || !next.to || next.from === next.to) throw new Error("Revisá la hora de inicio y fin.");
        if (!next.days.length) throw new Error("Elegí al menos un día.");
        await saveMode(ui, d, m.id, next);
        toast(`Modo ${next.name} guardado. ${SOON}`); back();
      });
    } },
      card(!fixed && field("Nombre", name), el("div", { class: "two" }, field("Empieza", from), field("Termina", to)), days.node,
        el("p", { class: "s" }, "Los días son en los que empieza. Si termina más temprano de lo que empieza, sigue hasta el día siguiente.")),
      card(el("h2", {}, "Qué sigue funcionando"), el("div", { class: "list" }, okRow("phone", "Llamadas", "Contestar y llamar"), okRow("heart", "Emergencias", "Siempre a la mano"), okRow("clock", "Alarma", "Para despertarse solo"))),
      el("button", { type: "submit" }, "Guardar modo"),
      !fixed && !isNew && button("Quitar este modo", (e) => busy(e.currentTarget, async () => { await saveMode(ui, d, m.id, null); toast("Modo quitado."); back(); }), { kind: "text bad" })),
  ], on);
}

// ---------- reglas por app ----------
async function loadRules(ui, d) {
  const [{ data: pol, error }, labels] = await Promise.all([
    ui.sb.from("policies").select("blocked_apps,url_blocklist,app_schedules,limits,screen_check").eq("device_id", d.id).single(), ui.loadLabels(d)]);
  if (error) throw error;
  return { pol, labels };
}

/** Qué se puede con una app, en palabras: { tag, tone, text } */
function ruleOf(pol, pkg) {
  if ((pol.blocked_apps || []).includes(pkg)) return { tag: "Bloqueada", tone: "bad", text: "Bloqueada siempre" };
  const s = (pol.app_schedules || []).filter((x) => x.package === pkg), lim = pol.limits?.apps?.find((x) => x.package === pkg);
  const parts = s.map((x) => `${fmtHm(x.from)} a ${fmtHm(x.to)}, ${daysText(x.days).toLowerCase()}`);
  if (lim) parts.push(limitText(lim));
  return parts.length ? { tag: s.length ? "Con horario" : "Con límite", tone: "mid", text: parts.join(". ") } : { tag: "Permitida", tone: "ok", text: "A cualquier hora" };
}
export function limitText({ week, weekend }) {
  const t = (v) => (v == null ? "sin límite" : fmtLong(v * 60));
  return week === weekend ? `${t(week)} al día` : `Lun a vie ${t(week)}, fin de semana ${t(weekend)}`;
}

async function appsView(ui, d) {
  const { pol, labels } = await loadRules(ui, d);
  const ruled = [...(pol.blocked_apps || []), ...(pol.app_schedules || []).map((s) => s.package), ...(pol.limits?.apps || []).map((a) => a.package)];
  const pkgs = [...new Set([...ruled, ...Object.keys(labels)])], name = (p) => labels[p] || p;
  pkgs.sort((a, b) => ruled.includes(b) - ruled.includes(a) || name(a).localeCompare(name(b)));
  const colors = appColors(pkgs), blocked = (pol.url_blocklist || []).length;
  const code = el("input", { id: "app-code", placeholder: "com.ejemplo.app", autocapitalize: "none", autocomplete: "off" });
  return [
    note("Tocá una app para permitirla, ponerle horario o límite, o bloquearla."),
    card(pkgs.length ? el("div", { class: "list" }, pkgs.map((p) => {
      const r = ruleOf(pol, p);
      return item({ lead: appTile(name(p), colors[p][0]), title: name(p), sub: r.text, right: pill(r.tag, r.tone), onclick: () => editApp(ui, d, p) });
    })) : item({ lead: tile(icon("gear")), title: "Todavía no hay apps", sub: "Aparecen aquí cuando tu hijo las usa." })),
    card(el("div", { class: "list" },
      item({ lead: icon("globe"), title: "Sitios bloqueados", sub: `Filtro de adultos${blocked ? `, más ${blocked} que agregaste` : ""}`, onclick: () => ui.go("reglas", "sitios") }),
      item({ lead: icon("eye"), title: "Revisar la pantalla con IA", sub: "La revisión se hace dentro del celular", right: toggle(pol.screen_check !== false, "Revisar la pantalla con IA", async (on) => {
        await changePolicy(ui, d, () => ({ screen_check: on }));
        toast(`Revisión de pantalla ${on ? "encendida" : "apagada"}. ${SOON}`);
      }) }))),
    el("details", { class: "card" }, el("summary", { class: "item" }, el("div", { class: "grow" }, el("div", { class: "t" }, "¿No sale la app?"), el("div", { class: "s" }, "Agregala por su código de Google Play")), el("span", { class: "chev" }, icon("down", 18))),
      el("form", { class: "more", onsubmit: (e) => {
        e.preventDefault();
        const p = code.value.trim();
        if (!/^[A-Za-z]\w*(\.\w+)+$/.test(p)) return toast("El código se ve así: com.ejemplo.app. Sale en la dirección de la app en Google Play.");
        editApp(ui, d, p);
      } }, field("Código de la app", code), el("button", { type: "submit", class: "sec" }, "Ponerle regla"))),
  ];
}

function editApp(ui, d, pkg) {
  const back = () => ui.go("reglas", "apps");
  ui.detail(d.labels?.[pkg] || pkg, back, "reglas", async () => {
    const { pol } = await loadRules(ui, d);
    const scheds = (pol.app_schedules || []).filter((s) => s.package === pkg), s = scheds[0], lim = pol.limits?.apps?.find((a) => a.package === pkg);
    const from = el("input", { id: "app-from", type: "time", value: s?.from || "15:00" }), to = el("input", { id: "app-to", type: "time", value: s?.to || "18:00" });
    const days = dayPicker(s?.days?.length ? s.days : [1, 2, 3, 4, 5, 6, 7]);
    const week = timeSelect("app-week", lim?.week), weekend = timeSelect("app-weekend", lim?.weekend);
    const hours = card(el("h2", {}, "Horario permitido"), el("div", { class: "two" }, field("Desde", from), field("Hasta", to)), days.node, el("p", { class: "s" }, "Fuera de ese horario, y en los días que no marqués, queda bloqueada."),
      scheds.length > 1 && el("p", { class: "s" }, "Esta app tenía varios horarios. Al guardar queda solo este."));
    const time = card(el("h2", {}, "Límite de tiempo por día"), el("div", { class: "two" }, field("Lunes a viernes", week), field("Fin de semana", weekend)), notReady(d, "Los límites empiezan a funcionar"));
    const paint = (v) => { hours.hidden = v !== "horario"; time.hidden = v === "no"; };
    const mode = choice([["si", "Permitida"], ["horario", "Con horario"], ["no", "Bloqueada"]], (pol.blocked_apps || []).includes(pkg) ? "no" : s ? "horario" : "si", { label: "Regla", kind: "seg-pick", onpick: paint });
    paint(mode.value);
    return [mode.node, hours, time, button("Guardar regla", (e) => busy(e.currentTarget, async () => {
      const v = mode.value;
      if (v === "horario" && !(from.value && to.value && from.value < to.value)) throw new Error("La hora de inicio tiene que ser antes que la de fin.");
      if (v === "horario" && !days.value.length) throw new Error("Elegí al menos un día.");
      await changePolicy(ui, d, (p) => {
        const blocked_apps = (p.blocked_apps || []).filter((x) => x !== pkg);
        if (v === "no") return { blocked_apps: [...blocked_apps, pkg] }; // el horario y el límite quedan guardados por si la vuelve a permitir
        const app_schedules = (p.app_schedules || []).filter((x) => x.package !== pkg);
        if (v === "horario") app_schedules.push({ package: pkg, from: from.value, to: to.value, days: days.value });
        const apps = (p.limits?.apps || []).filter((x) => x.package !== pkg), w = readTime(week), e2 = readTime(weekend);
        if (w != null || e2 != null) apps.push({ package: pkg, week: w, weekend: e2 });
        return { blocked_apps, app_schedules, limits: { total: null, ...p.limits, apps } };
      });
      toast(`Regla guardada. ${SOON}`); back();
    }))];
  });
}

function sitesRule(ui, d) {
  return ui.detail("Sitios bloqueados", () => ui.go("reglas", "apps"), "reglas", async () => {
    const { pol } = await loadRules(ui, d);
    const list = pol.url_blocklist || [], reload = () => sitesRule(ui, d);
    const site = el("input", { id: "site", placeholder: "ejemplo.com", autocapitalize: "none", autocomplete: "off", inputmode: "url" });
    return [
      card(item({ lead: tile(icon("lock"), "tint"), title: "Filtro de adultos", sub: "Siempre bloquea los sitios para adultos en Chrome" })),
      el("form", { class: "card", onsubmit: (e) => {
        e.preventDefault();
        busy(e.submitter, async () => {
          const s = site.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/$/, "");
          if (!/^[^\s/]+\.[^\s/]+(\/\S*)?$/.test(s)) throw new Error("Escribí el sitio así: ejemplo.com");
          await changePolicy(ui, d, (p) => ({ url_blocklist: [...new Set([...(p.url_blocklist || []), s])] }));
          toast(`${s} queda bloqueado. ${SOON}`); reload();
        });
      } }, field("Bloquear un sitio", site), el("button", { type: "submit" }, "Bloquear")),
      list.length > 0 && card(el("div", { class: "list" }, list.map((s) => item({ title: s, right: button("Quitar", (e) => busy(e.currentTarget, async () => {
        await changePolicy(ui, d, (p) => ({ url_blocklist: (p.url_blocklist || []).filter((x) => x !== s) })); reload();
      }), { kind: "text quiet", "aria-label": "Quitar " + s }) })))),
    ];
  });
}
