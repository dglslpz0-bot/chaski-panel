import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY } from "./config.js";
import { planView, licenseState, planText } from "./billing.js";
import { newFamilyKeys, unlockFamilyKey, openSealed, rememberKey, recallKey, forgetKeys } from "./crypto.js";
import { appLabels, activeMode, versionAtLeast } from "./history.js";
import { el, icon, button, card, tile, item, pill, row, note, warn, field, toast, busy, fmtTime, ago, face, backHead } from "./kit.js";
import { todayView } from "./today.js";
import { alertsView, messagesView, usageView } from "./views.js";
import { rulesView, NEEDS } from "./rules.js";
import { loadPrivate } from "./extras.js";
import { catchInvite, pendingInvite, dropInvite, acceptInviteView, adultsView } from "./adults.js";

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById("app");
const nav = document.getElementById("nav");
const state = { user: null, family: null, key: null, devices: [], device: null, tab: "hoy", view: null };

// ---------- pantallas ----------
const NAV = [["hoy", "Hoy", "home"], ["alertas", "Alertas", "bell"], ["mensajes", "Mensajes", "chat"], ["uso", "Uso", "clock"], ["reglas", "Reglas", "modes"]];
let turn = 0; // si ya se abrió otra pantalla, lo que llegue tarde no la pisa

function show(...nodes) {
  turn++; state.view = null;
  nav.hidden = true; app.classList.remove("with-nav");
  app.replaceChildren(...nodes); window.scrollTo(0, 0);
}

/** Menú de abajo, con la sección actual marcada. */
function showNav(current) {
  nav.hidden = false; app.classList.add("with-nav");
  nav.replaceChildren(...NAV.map(([id, label, ico]) => el("button", { type: "button", "aria-current": id === current && "page", onclick: () => go(id) },
    el("span", { class: "ico" }, icon(ico, 24), id === "alertas" && state.unseen > 0 && el("span", { class: "badge" }, state.unseen > 9 ? "9+" : state.unseen)),
    label)));
}

/** Pinta el encabezado enseguida y el contenido cuando llega. draw devuelve la lista de nodos. */
async function open({ head, tab, view, onfail }, draw) {
  show();
  const mine = turn;
  state.view = view || null;
  if (tab) { state.tab = tab; showNav(tab); }
  const body = el("div", { class: "stack" }, el("p", { class: "muted" }, "Cargando…"));
  app.replaceChildren(...[head].flat().filter(Boolean), body);
  try {
    const nodes = await draw();
    if (mine === turn) { body.replaceChildren(...nodes.flat().filter(Boolean)); body.dispatchEvent(new Event("ready")); }
  } catch (e) {
    if (mine !== turn) return;
    body.replaceChildren(...[warn(el("p", {}, "No se pudo cargar: " + e.message), button("Reintentar", () => open({ head, tab, view, onfail }, draw), { kind: "line" })), onfail?.()].filter(Boolean));
  }
}

/** Título de una sección, con el nombre del hijo arriba. */
const sectionHead = (title, right) => el("header", { class: "head" }, el("div", { class: "grow" }, el("div", { class: "who" }, state.device.child_name), el("h1", {}, title)), right);
/** Pantalla de detalle: flecha para volver y el menú de abajo a la vista. */
const detail = (title, back, tab, draw, right) => open({ head: backHead(title, back, right), tab }, draw);

function go(tab, arg) {
  const d = state.device;
  if (!d) return homeView();
  if (tab === "hoy") return open({ head: deviceHead(d), tab, view: "hoy", onfail: () => lockButton(d) }, async () => {
    if (arg !== "fresh") await refresh();
    if (state.device) return todayView(ui, state.device);
    homeView(); return [];
  });
  if (tab === "alertas") return open({ head: sectionHead("Alertas"), tab, view: "alertas" }, async () => {
    const nodes = await alertsView(ui, d);
    markSeen(d); return nodes;
  });
  if (tab === "mensajes") return open({ head: sectionHead("Mensajes"), tab }, () => messagesView(ui, d, arg));
  if (tab === "uso") return usageView(ui, d, arg);
  if (tab === "reglas") return rulesView(ui, d, arg);
}

/** Lo que comparten las pantallas que viven en otros archivos. */
const ui = { sb, state, show, open, detail, sectionHead, go, loadEvents, loadLabels, sendCommand, modeNow, lockButton, updateButton };

// ---------- arranque ----------
sb.auth.onAuthStateChange((_e, session) => { state.user = session?.user ?? null; });
init();

async function init() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const { data } = await sb.auth.getSession();
  state.user = data.session?.user ?? null;
  catchInvite();
  const pago = new URLSearchParams(location.search).get("pago");
  if (pago) {
    history.replaceState(null, "", location.pathname);
    toast(pago === "ok" ? "¡Gracias! Estamos confirmando tu pago, en un momento se actualiza tu plan." : "El pago no se completó.");
  }
  route();
}

async function route() {
  if (!state.user) return loginView();
  const { data: fams, error } = await sb.from("families").select("*").order("created_at").limit(1);
  if (error) return show(warn(el("p", {}, "No se pudo cargar: " + error.message), button("Reintentar", route, { kind: "line" }), button("Cerrar sesión", logout, { kind: "clear" })));
  state.family = fams?.[0] ?? null;
  if (pendingInvite()) {
    if (!state.family) return acceptInviteView(ui, route);
    dropInvite(); toast("Esta cuenta ya tiene una familia. Para usar la invitación, entrá con otra cuenta.");
  }
  if (!state.family) return createFamilyView();
  state.key = state.key || (await recallKey(state.family.id));
  if (!state.key) return unlockView();
  if (licenseState(state.family).blocked) return openPlan(null);
  return homeView();
}

async function logout() {
  await forgetKeys(); await sb.auth.signOut();
  if (channel) { sb.removeChannel(channel); channel = null; }
  Object.assign(state, { user: null, family: null, key: null, device: null, devices: [], unseen: 0 });
  route();
}

// ---------- acceso ----------
const brand = () => el("div", { class: "brand" }, el("img", { src: "icon.svg", alt: "", width: 40, height: 40 }), "chaski");
const logoutButton = () => button("Cerrar sesión", logout, { kind: "clear" });

function loginView() {
  const email = el("input", { id: "email", type: "email", autocomplete: "email", required: true });
  const pass = el("input", { id: "pass", type: "password", autocomplete: "current-password", minlength: 8, required: true });
  show(brand(),
    el("div", { class: "intro" }, el("h1", {}, "Acompañá a tu hijo en el celular"),
      el("p", { class: "muted" }, "Entrá con tu correo para ver las alertas y poner las reglas de la casa.")),
    pendingInvite() && el("p", { class: "card soft-sun" }, "Te invitaron a una familia. Creá tu cuenta, o entrá si ya tenés una, para aceptar.") || "",
    el("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      const mode = e.submitter?.dataset.mode;
      await busy(e.submitter, async () => {
        const fn = mode === "signup" ? sb.auth.signUp.bind(sb.auth) : sb.auth.signInWithPassword.bind(sb.auth);
        const { data, error } = await fn({ email: email.value.trim(), password: pass.value,
          options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (mode === "signup" && !data.session) { toast("Te mandamos un correo para confirmar la cuenta."); return; }
        state.user = data.user; route();
      });
    } },
      field("Correo", email), field("Contraseña (mínimo 8)", pass),
      el("button", { type: "submit", "data-mode": "login" }, "Entrar"),
      el("button", { type: "submit", class: "sec", "data-mode": "signup" }, "Crear cuenta")));
}

// ---------- familia y clave familiar ----------
function createFamilyView() {
  const name = el("input", { id: "fname", value: "Familia " });
  const parent = el("input", { id: "pname", value: "Papá", maxlength: 30 });
  const p1 = el("input", { id: "p1", type: "password", minlength: 10, autocomplete: "new-password" });
  const p2 = el("input", { id: "p2", type: "password", minlength: 10, autocomplete: "new-password" });
  show(brand(), el("div", { class: "intro" }, el("h1", {}, "Creá tu familia")),
    el("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      if (p1.value.length < 10) return toast("La clave familiar debe tener al menos 10 caracteres.");
      if (p1.value !== p2.value) return toast("Las claves no coinciden.");
      await busy(e.submitter, async () => {
        const k = await newFamilyKeys(p1.value);
        const { error } = await sb.rpc("create_family", { p_name: name.value, p_parent_name: parent.value,
          p_public_key: k.publicKey, p_wrapped_private_key: k.wrapped, p_key_salt: k.salt, p_key_iv: k.iv });
        if (error) throw error;
        state.key = k.privateKey;
        const { data } = await sb.from("families").select("*").limit(1);
        state.family = data[0];
        await rememberKey(state.family.id, state.key);
        toast("¡Familia creada! Tenés 7 días de prueba gratis.");
        homeView();
      });
    } },
      card(field("Nombre de la familia", name), field("Cómo te va a llamar la app (Papá, Mamá, Abuela)", parent)),
      card(el("h2", {}, "Clave familiar"),
        el("p", { class: "s" }, "Con esta clave se cifra todo lo que manda el celular de tu hijo. Nadie más la conoce, ni siquiera Chaski."),
        field("Clave familiar (mínimo 10 caracteres)", p1), field("Repetí la clave", p2),
        el("p", { class: "advice" }, icon("lock", 20), el("span", {}, "Anotala en un lugar seguro. Si la perdés, no se puede recuperar el historial."))),
      el("button", { type: "submit" }, "Crear familia"), logoutButton()));
}

function unlockView() {
  const p = el("input", { id: "unlock", type: "password", autocomplete: "current-password" });
  show(brand(), el("div", { class: "intro" }, el("h1", {}, "Abrí tu panel"),
    el("p", { class: "muted" }, "Escribí la clave familiar para leer la información en este celular. Solo se pide una vez.")),
    el("form", { class: "card", onsubmit: async (e) => {
      e.preventDefault();
      await busy(e.submitter, async () => {
        const { data: mine, error } = await sb.from("member_keys").select("*").eq("user_id", state.user.id).single();
        if (error) throw error;
        try { state.key = await unlockFamilyKey(mine, p.value); }
        catch { throw new Error("Clave familiar incorrecta."); }
        await rememberKey(state.family.id, state.key);
        route();
      });
    } }, field("Clave familiar", p), el("button", { type: "submit" }, "Abrir")), logoutButton());
}

// ---------- inicio ----------
const CURRENT = "chaski-celular";
let channel = null;

/** Trae los celulares con sus modos, y la última versión publicada. */
async function refresh() {
  const { data, error } = await sb.from("devices").select("*").eq("released", false).order("created_at");
  if (error) throw error;
  // Se conserva el mismo objeto de cada celular: guarda los nombres de apps ya aprendidos.
  state.devices = data.map((d) => Object.assign(state.devices.find((x) => x.id === d.id) || {}, d));
  state.device = state.devices.find((d) => d.id === (state.device?.id || localStorage.getItem(CURRENT))) || state.devices[0] || null;
  await loadModes(state.devices);
  const { data: rel } = await sb.from("app_releases").select("version_name").order("version_code", { ascending: false }).limit(1);
  state.latest = rel?.[0]?.version_name ?? null;
  countUnseen();
}

async function homeView() {
  show(el("p", { class: "muted" }, "Cargando…"));
  try { await refresh(); }
  catch (e) { return show(warn(el("p", {}, "No se pudo cargar: " + e.message), button("Reintentar", homeView, { kind: "line" }))); }
  subscribeRealtime();
  if (state.device) return go("hoy", "fresh");
  show(brand(), el("div", { class: "intro" }, el("h1", {}, state.family.name), el("p", { class: "muted" }, "Agregá el celular de tu hijo para empezar.")),
    card(item({ lead: tile(icon("phone"), "tint"), title: "Todavía no hay celulares", sub: "Te damos un código para enlazarlo" }),
      button("Agregar celular", addDeviceView, { ico: "plus" })),
    button("Ajustes", settingsView, { kind: "clear" }));
}

const isOnline = (d) => d.last_seen && Date.now() - new Date(d.last_seen) < 5 * 60000;
/** Desde la 0.4.0 se puede instalar sin cable: no ser administrador es una forma de instalarla, no una falla. */
const noCable = (d) => !d.device_owner && versionAtLeast(d.app_version, "0.4.0");
const problems = (d) => [!d.device_owner && !noCable(d) && "sin modo administrador", !d.accessibility_ok && "la IA está apagada", !d.notifications_ok && "los mensajes están apagados"].filter(Boolean);

/** Quién es, si está en línea, y para cambiar de hijo cuando hay varios. */
function deviceHead(d) {
  const many = state.devices.length > 1;
  const who = [face(d.child_name), el("div", { class: "grow" }, el("h1", {}, d.child_name),
    el("div", { class: "s" }, `${isOnline(d) ? "En línea" : "Visto " + ago(d.last_seen)} · batería ${d.battery ?? "?"}%`))];
  const others = el("div", { class: "card", hidden: true }, el("div", { class: "list" }, state.devices.filter((x) => x !== d).map((x) =>
    item({ lead: face(x.child_name), title: x.child_name, sub: isOnline(x) ? "En línea" : "Visto " + ago(x.last_seen), onclick: () => pickDevice(x) }))));
  const top = el("header", { class: "head" },
    many ? el("button", { type: "button", class: "item", "aria-expanded": "false", "aria-label": `${d.child_name}. Cambiar de celular`, onclick: (e) => {
      others.hidden = !others.hidden; e.currentTarget.setAttribute("aria-expanded", String(!others.hidden));
    } }, ...who, icon("down", 20)) : el("div", { class: "item" }, ...who),
    el("button", { type: "button", class: "iconbtn white", "aria-label": "Ajustes", onclick: settingsView }, icon("gear")));
  return many ? [top, others] : top;
}
function pickDevice(d) {
  state.device = d; state.unseen = 0;
  localStorage.setItem(CURRENT, d.id);
  go("hoy");
}

// ---------- alertas sin ver ----------
const seenKey = (d) => "chaski-visto-" + d.id;
function markSeen(d) {
  localStorage.setItem(seenKey(d), new Date().toISOString());
  if (state.device === d) { state.unseen = 0; if (!nav.hidden) showNav(state.tab); }
}
/** Cuántas alertas urgentes o por revisar llegaron desde la última vez que se abrió Alertas. */
async function countUnseen() {
  const d = state.device;
  if (!d) return;
  const since = localStorage.getItem(seenKey(d)) || new Date(Date.now() - 86400000).toISOString();
  const { data } = await sb.from("events").select("id").eq("device_id", d.id).eq("kind", "alert").in("severity", ["critical", "warning"]).gt("occurred_at", since).limit(10);
  if (state.device !== d || state.view === "alertas") return;
  state.unseen = data?.length || 0;
  if (!nav.hidden) showNav(state.tab);
}

// ---------- modos y pausa ----------
/** Deja en cada celular sus modos y hasta cuándo lo abrió el papá, si lo hizo. */
async function loadModes(devices) {
  if (!devices.length) return;
  const ids = devices.map((d) => d.id);
  const { data: pols } = await sb.from("policies").select("device_id,modes").in("device_id", ids);
  for (const d of devices) d.modes = pols?.find((p) => p.device_id === d.id)?.modes || [];
  // Si un celular se reinstaló, tiene llave nueva: se le vuelven a cifrar sus lugares y tareas.
  for (const d of devices) if (d.public_key) loadPrivate(ui, d).catch(() => {});
  if (!devices.some((d) => activeMode(d.modes))) return;
  const { data: cmds } = await sb.from("commands").select("device_id,created_at,args").in("device_id", ids).eq("type", "unlock")
    .order("created_at", { ascending: false }).limit(50);
  for (const d of devices) d.skippedAt = cmds?.find((c) => c.device_id === d.id && c.args?.skip_mode)?.created_at;
}

/** { mode, until } si ahora está solo para llamadas por un modo; null si no, o si el papá ya lo abrió. */
function modeNow(d) {
  if (!versionAtLeast(d.app_version, NEEDS)) return null;
  const a = activeMode(d.modes);
  return a && !(d.skippedAt && new Date(d.skippedAt) >= a.start) ? a : null;
}

/** El botón principal del celular: pausar, quitar la pausa o abrirlo durante un modo. */
function lockButton(d, kind = "line") {
  const m = !d.locked && modeNow(d);
  if (m) return button("Abrir por hoy", (e) => busy(e.currentTarget, async () => {
    await sendCommand(d, "unlock", { skip_mode: true });
    d.skippedAt = new Date().toISOString();
    toast(`Abriendo el teléfono. El modo ${m.mode.name} vuelve en su próximo horario.`);
    if (state.view === "hoy" || state.view === "modos") reload();
  }), { kind });
  return button(d.locked ? "Quitar pausa" : "Pausar", (e) => busy(e.currentTarget, () => sendCommand(d, d.locked ? "unlock" : "lock")),
    { kind: d.locked ? "" : kind, ico: d.locked ? undefined : "pause" });
}
const reload = () => (state.view === "modos" ? go("reglas", "modos") : go("hoy"));

function updateButton(d) {
  const can = state.latest && versionAtLeast(d.app_version, NEEDS) && !versionAtLeast(d.app_version, state.latest);
  return can && button(`Actualizar a ${state.latest}`, (e) => busy(e.currentTarget, () => sendCommand(d, "update")), { kind: "sec" });
}

async function sendCommand(d, type, args = {}) {
  if (["ring", "add_time", "update"].includes(type) && !versionAtLeast(d.app_version, NEEDS))
    throw new Error(`Eso funciona cuando el celular tenga Chaski ${NEEDS}.`);
  const { error } = await sb.from("commands").insert({ family_id: d.family_id, device_id: d.id, type, args, created_by: state.user.id });
  if (error) throw error;
  toast({ lock: "Pausando el teléfono… (menos de 30 segundos)", unlock: "Quitando la pausa…", locate: "Pidiendo la ubicación…",
    release: "Quitando Chaski del teléfono…", sync_policy: "Enviando reglas…", ring: "El celular va a sonar un minuto, aunque esté en silencio.",
    add_time: `Listo: ${args.minutes} minutos más por hoy.`, update: "Actualizando Chaski en el teléfono… (puede tardar unos minutos)" }[type] || "Enviado");
}

// ---------- ajustes ----------
function settingsView() {
  const back = homeView;
  open({ head: backHead("Ajustes", back) }, async () => {
    const [{ data: adults }, push] = await Promise.all([
      sb.from("family_members").select("display_name").eq("family_id", state.family.id).order("created_at"), pushItem()]);
    return [
      card(el("h2", {}, "Celulares"),
        state.devices.length > 0 && el("div", { class: "list" }, state.devices.map((d) => {
          const bad = problems(d);
          return item({ lead: face(d.child_name), title: d.child_name, sub: bad.length ? `${d.model || "Celular"} · ${bad[0]}` : `${d.model || "Celular"} · todo activo`,
            right: pill(bad.length ? "Revisar" : "Protegido", bad.length ? "bad" : "ok"), onclick: () => deviceSettings(d) });
        })),
        button("Agregar celular", addDeviceView, { kind: "sec", ico: "plus" })),
      card(el("div", { class: "list" },
        item({ lead: icon("heart"), title: "Adultos de la familia", sub: adults?.map((a) => a.display_name || "Adulto").join(", "), onclick: () => adultsView(ui, settingsView) }),
        push,
        item({ lead: icon("lock"), title: "Clave familiar", sub: "Guardada en este navegador. Cerrar sesión la borra de aquí." }),
        item({ lead: icon("check"), title: "Tu plan", sub: planText(state.family), onclick: () => openPlan(settingsView) }))),
      logoutButton()];
  });
}

/** Un celular: estado, versión y cómo quitar Chaski. */
function deviceSettings(d) {
  const check = (ok, yes, no) => item({ lead: tile(icon(ok ? "check" : "alert"), ok ? "tint" : "urgent"), title: ok ? yes : no });
  const bad = problems(d);
  open({ head: backHead(d.child_name, settingsView) }, async () => [
    card(el("div", {}, el("div", { class: "t" }, d.model || "Celular"),
      el("div", { class: "s" }, `Android ${d.android_version || "?"} · Chaski ${d.app_version || "?"} · batería ${d.battery ?? "?"}% · ${isOnline(d) ? "en línea" : "visto " + ago(d.last_seen)}`)),
      updateButton(d)),
    card(el("h2", {}, "Protección"),
      noCable(d) ? item({ lead: tile(icon("bell"), "sun"), title: "Instalada sin cable", sub: "Android deja quitarla. Te avisamos si lo intentan, si apagan algo o si el celular pasa 3 horas sin comunicarse." })
        : check(d.device_owner, "Protegido contra desinstalar", "Sin modo administrador: lo pueden desinstalar"),
      check(d.accessibility_ok, "Revisión de pantalla activa", "La revisión de pantalla está apagada"),
      check(d.notifications_ok, "Mensajes activos", "Los mensajes están apagados"),
      (!d.accessibility_ok || !d.notifications_ok) && el("p", { class: "s" }, `Para arreglarlo, abrí Chaski en el celular de ${d.child_name} y tocá "Completar la configuración".`),
      bad.includes("sin modo administrador") && el("p", { class: "s" }, "El modo administrador se activa con la guía de instalación, por cable.")),
    card(el("h2", {}, "Quitar Chaski"),
      el("p", { class: "s" }, "Levanta todos los bloqueos y deja desinstalar la app, sin restablecer el teléfono."),
      button("Quitar Chaski de este celular", (e) => {
        if (!confirm(`¿Seguro que querés quitar Chaski del celular de ${d.child_name}?`)) return;
        busy(e.currentTarget, () => sendCommand(d, "release"));
      }, { kind: "danger" })),
  ]);
}

function openPlan(back) { planView({ sb, show, state, back, logout }); }

function addDeviceView() {
  const name = el("input", { id: "child", placeholder: "Nombre de tu hijo o hija", maxlength: 30 });
  show(backHead("Agregar celular", settingsView), el("form", { class: "card", onsubmit: async (e) => {
    e.preventDefault();
    const who = name.value.trim();
    if (!who) return toast("Escribí el nombre.");
    await busy(e.submitter, async () => {
      const { data: code, error } = await sb.rpc("create_pairing_code", { p_family: state.family.id, p_child_name: who });
      if (error) throw error;
      show(backHead("Celular de " + who, homeView),
        card(el("h2", {}, "Tu código"), el("p", { class: "code" }, code), el("p", { class: "s" }, "Vence en 30 minutos.")),
        card(el("div", { class: "list" },
          item({ lead: tile("1", "tint"), title: `Abrí Chaski en el celular de ${who}` }),
          item({ lead: tile("2", "tint"), title: "Leé con tu hijo qué se supervisa y marcá el consentimiento" }),
          item({ lead: tile("3", "tint"), title: "Escribí este código" }))),
        button("Listo", homeView));
    });
  } }, field("¿De quién es el celular?", name), el("button", { type: "submit" }, "Generar código")));
}

// ---------- datos de un celular ----------
async function loadEvents(d, kinds, limit = 150, { before, after } = {}) {
  let q = sb.from("events").select("*").eq("device_id", d.id).in("kind", kinds);
  if (before) q = q.lt("occurred_at", before);
  if (after) q = q.gte("occurred_at", after);
  const { data, error } = await q.order("occurred_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return Promise.all(data.map(async (ev) => {
    try { return { ...ev, p: await openSealed(state.key, ev.payload_enc) }; }
    catch { return { ...ev, p: null }; }
  }));
}

/** Nombres visibles de las apps de este celular, aprendidos de los reportes recientes. */
async function loadLabels(d) {
  d.labels = { ...appLabels(await loadEvents(d, ["app"], 200)), ...d.labels };
  return d.labels;
}

// ---------- tiempo real y notificaciones ----------
function subscribeRealtime() {
  if (channel) return;
  channel = sb.channel("family-" + state.family.id)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "events", filter: `family_id=eq.${state.family.id}` }, (msg) => {
      if (msg.new.kind !== "alert") return;
      const d = state.devices.find((x) => x.id === msg.new.device_id);
      toast(`Nueva alerta en el celular de ${d?.child_name || "tu hijo"}`);
      if (state.device?.id !== msg.new.device_id) return;
      if (state.view === "alertas") go("alertas"); else countUnseen();
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "devices", filter: `family_id=eq.${state.family.id}` }, (msg) => {
      const d = state.devices.find((x) => x.id === msg.new.id);
      if (!d) return;
      const was = d.locked;
      Object.assign(d, msg.new);
      if (d === state.device && was !== d.locked && (state.view === "hoy" || state.view === "modos")) reload();
    })
    .subscribe();
}

/** Renglón de ajustes para recibir alertas en este celular. */
async function pushItem() {
  const lead = icon("bell"), title = "Alertas en este celular";
  if (!("PushManager" in window) || !("serviceWorker" in navigator)) {
    return item({ lead, title, sub: "En iPhone: abrí este panel en Safari, tocá Compartir, Agregar a inicio, y abrilo desde ahí." });
  }
  const reg = await navigator.serviceWorker.getRegistration();
  const on = Notification.permission === "granted" && !!(await reg?.pushManager.getSubscription());
  return item({ lead, title, sub: on ? "Te avisa aunque Chaski esté cerrada" : "Están apagadas",
    right: on ? pill("Activas", "ok") : button("Activar", (e) => { const b = e.currentTarget; busy(b, async () => { await enablePush(); b.replaceWith(pill("Activas", "ok")); }); }, { kind: "text" }) });
}

async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("No diste permiso para notificaciones.");
  const reg = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(VAPID_PUBLIC_KEY.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - VAPID_PUBLIC_KEY.length % 4) % 4)), (c) => c.charCodeAt(0));
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
  const j = sub.toJSON();
  const { error } = await sb.from("push_subscriptions").upsert({ family_id: state.family.id, user_id: state.user.id,
    endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: "endpoint" });
  if (error) throw error;
  toast("¡Listo! Vas a recibir las alertas en este celular.");
}
