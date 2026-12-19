import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY } from "./config.js";
import { planView, licenseState } from "./billing.js";
import { newFamilyKeys, unlockFamilyKey, openSealed, rememberKey, recallKey, forgetKeys } from "./crypto.js";

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const app = document.getElementById("app");
const topActions = document.getElementById("top-actions");
const state = { user: null, family: null, key: null, devices: [], device: null, tab: "alertas" };

// ---------- utilidades de interfaz (todo el texto entra como texto, nunca como HTML) ----------
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}
const show = (...nodes) => { app.replaceChildren(...nodes); window.scrollTo(0, 0); };
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = "none"), 4000);
}
const fmt = (d) => new Date(d).toLocaleString("es-GT", { dateStyle: "medium", timeStyle: "short" });
const ago = (d) => {
  if (!d) return "nunca";
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 2) return "ahora"; if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60); if (h < 48) return `hace ${h} h`;
  return fmt(d);
};
async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message || String(e)); } finally { btn.disabled = false; }
}
function field(label, input) { return el("div", {}, el("label", { for: input.id }, label), input); }

// ---------- arranque ----------
sb.auth.onAuthStateChange((_e, session) => { state.user = session?.user ?? null; });
init();

async function init() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const { data } = await sb.auth.getSession();
  state.user = data.session?.user ?? null;
  const pago = new URLSearchParams(location.search).get("pago");
  if (pago) {
    history.replaceState(null, "", location.pathname);
    toast(pago === "ok" ? "¡Gracias! Estamos confirmando tu pago, en un momento se actualiza tu plan." : "El pago no se completó.");
  }
  route();
}

async function route() {
  topActions.replaceChildren();
  if (!state.user) return loginView();
  topActions.append(el("button", { class: "ghost", style: "color:#F7F5F0;border-color:#33415C", onclick: logout }, "Salir"));
  const { data: fams, error } = await sb.from("families").select("*").order("created_at").limit(1);
  if (error) return show(el("p", {}, "Error: " + error.message));
  state.family = fams?.[0] ?? null;
  if (!state.family) return createFamilyView();
  state.key = state.key || (await recallKey(state.family.id));
  if (!state.key) return unlockView();
  if (licenseState(state.family).blocked) return openPlan(false);
  return homeView();
}

async function logout() {
  await forgetKeys(); await sb.auth.signOut();
  Object.assign(state, { user: null, family: null, key: null, device: null });
  route();
}

// ---------- acceso ----------
function loginView() {
  const email = el("input", { id: "email", type: "email", autocomplete: "email", required: true });
  const pass = el("input", { id: "pass", type: "password", autocomplete: "current-password", minlength: 8, required: true });
  const form = el("form", { class: "card", onsubmit: async (e) => {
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
    el("h1", {}, "Panel para papás"),
    el("p", { class: "muted" }, "Entrá con tu correo para ver las alertas y controlar el celular de tus hijos."),
    field("Correo", email), field("Contraseña (mínimo 8)", pass),
    el("div", { class: "row", style: "margin-top:16px" },
      el("button", { type: "submit", "data-mode": "login" }, "Entrar"),
      el("button", { type: "submit", class: "ghost", "data-mode": "signup" }, "Crear cuenta")));
  show(form);
}

// ---------- familia y clave familiar ----------
function createFamilyView() {
  const name = el("input", { id: "fname", value: "Familia " });
  const parent = el("input", { id: "pname", value: "Papá", maxlength: 30 });
  const p1 = el("input", { id: "p1", type: "password", minlength: 10, autocomplete: "new-password" });
  const p2 = el("input", { id: "p2", type: "password", minlength: 10, autocomplete: "new-password" });
  show(el("form", { class: "card", onsubmit: async (e) => {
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
    el("h1", {}, "Creá tu familia"),
    field("Nombre de la familia", name),
    field("Cómo te va a llamar la app (por ejemplo: Papá, Mamá, Abuela)", parent),
    el("h2", { style: "margin-top:20px" }, "Clave familiar"),
    el("p", { class: "muted small" }, "Con esta clave se cifra todo lo que manda el celular de tu hijo. Nadie más la conoce, ni siquiera Chaski. " +
      "Si la perdés, no se puede recuperar el historial. Anotala en un lugar seguro."),
    field("Clave familiar (mínimo 10 caracteres)", p1), field("Repetí la clave", p2),
    el("button", { type: "submit", style: "margin-top:16px" }, "Crear familia")));
}

function unlockView() {
  const p = el("input", { id: "unlock", type: "password", autocomplete: "current-password" });
  show(el("form", { class: "card", onsubmit: async (e) => {
    e.preventDefault();
    await busy(e.submitter, async () => {
      try { state.key = await unlockFamilyKey(state.family, p.value); }
      catch { throw new Error("Clave familiar incorrecta."); }
      await rememberKey(state.family.id, state.key);
      homeView();
    });
  } },
    el("h1", {}, "Abrí tu panel"),
    el("p", { class: "muted" }, "Escribí la clave familiar para leer la información en este dispositivo. Solo se pide una vez."),
    field("Clave familiar", p), el("button", { type: "submit", style: "margin-top:16px" }, "Abrir")));
}

// ---------- inicio ----------
let channel = null;
async function homeView() {
  const { data: devices } = await sb.from("devices").select("*").eq("released", false).order("created_at");
  state.devices = devices || [];
  subscribeRealtime();
  const f = state.family;
  const left = Math.ceil((new Date(f.license_until) - Date.now()) / 86400000);
  const planNames = { trial: "Prueba gratis", premium: "Premium", familia: "Familia", familia_grande: "Familia Grande", expired: "Vencido", cortesia: "Cortesía" };

  const list = state.devices.length
    ? el("div", { class: "grid" }, state.devices.map(deviceCard))
    : el("div", { class: "card" }, el("p", {}, "Todavía no agregaste ningún celular."));

  show(
    el("div", { class: "spread" }, el("h1", {}, f.name), el("button", { class: "link", onclick: () => openPlan(true) },
      f.plan === "cortesia" ? el("span", { class: "pill ok" }, "Cortesía · siempre activa")
        : el("span", { class: left > 3 ? "pill ok" : "pill bad" },
          `${planNames[f.plan] || f.plan} · ${left > 0 ? `${left} días` : "vencido"}`))),
    list,
    el("div", { class: "row", style: "margin-top:8px" },
      el("button", { onclick: addDeviceView }, "Agregar celular"),
      pushButton()));
}

function openPlan(canGoBack) {
  planView({ sb, el, show, toast, busy, state, back: canGoBack ? homeView : null });
}

function deviceCard(d) {
  const online = d.last_seen && Date.now() - new Date(d.last_seen) < 5 * 60000;
  return el("div", { class: "card" },
    el("div", { class: "spread" }, el("h2", {}, d.child_name), el("span", { class: online ? "pill ok" : "pill" }, online ? "En línea" : ago(d.last_seen))),
    el("p", { class: "muted small" }, `${d.model || "Teléfono"} · Android ${d.android_version || "?"} · batería ${d.battery ?? "?"}%`),
    el("div", { class: "row small" },
      el("span", { class: d.device_owner ? "pill ok" : "pill bad" }, d.device_owner ? "Protegido" : "Sin modo administrador"),
      el("span", { class: d.accessibility_ok ? "pill ok" : "pill bad" }, d.accessibility_ok ? "IA activa" : "IA apagada"),
      el("span", { class: d.notifications_ok ? "pill ok" : "pill bad" }, d.notifications_ok ? "Mensajes activos" : "Mensajes apagados"),
      d.locked && el("span", { class: "pill bad" }, "En pausa")),
    el("div", { class: "row", style: "margin-top:12px" },
      el("button", { onclick: () => deviceView(d) }, "Ver todo"),
      el("button", { class: d.locked ? "" : "danger", onclick: (e) => busy(e.target, () => sendCommand(d, d.locked ? "unlock" : "lock")) },
        d.locked ? "Quitar pausa" : "Pausar teléfono")));
}

async function sendCommand(d, type, args = {}) {
  const { error } = await sb.from("commands").insert({ family_id: d.family_id, device_id: d.id, type, args, created_by: state.user.id });
  if (error) throw error;
  toast({ lock: "Pausando el teléfono… (menos de 30 segundos)", unlock: "Quitando la pausa…", locate: "Pidiendo la ubicación…",
    release: "Quitando Chaski del teléfono…", sync_policy: "Enviando reglas…" }[type] || "Enviado");
}

function addDeviceView() {
  const name = el("input", { id: "child", placeholder: "Nombre de tu hijo o hija", maxlength: 30 });
  show(el("form", { class: "card", onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) return toast("Escribí el nombre.");
    await busy(e.submitter, async () => {
      const { data: code, error } = await sb.rpc("create_pairing_code", { p_family: state.family.id, p_child_name: name.value.trim() });
      if (error) throw error;
      show(el("div", { class: "card" },
        el("h1", {}, "Código para el celular de " + name.value.trim()),
        el("p", { class: "code" }, code),
        el("p", { class: "muted" }, "Abrí Chaski en el celular de tu hijo, marcá el consentimiento y escribí este código. Vence en 30 minutos."),
        el("button", { onclick: homeView }, "Listo")));
    });
  } },
    el("h1", {}, "Agregar celular"), field("¿De quién es el celular?", name),
    el("div", { class: "row", style: "margin-top:16px" }, el("button", { type: "submit" }, "Generar código"),
      el("button", { type: "button", class: "ghost", onclick: homeView }, "Cancelar"))));
}

// ---------- detalle de un celular ----------
const TABS = [["alertas", "Alertas"], ["mensajes", "Mensajes"], ["sitios", "Sitios"], ["apps", "Uso de apps"], ["ubicacion", "Ubicación"], ["reglas", "Reglas"]];

async function deviceView(d, tab = state.tab) {
  state.device = d; state.tab = tab;
  const body = el("div", { class: "card" }, el("p", { class: "muted" }, "Cargando…"));
  show(
    el("button", { class: "link", onclick: homeView }, "‹ Volver"),
    el("div", { class: "spread" }, el("h1", {}, d.child_name),
      el("button", { class: d.locked ? "" : "danger", onclick: (e) => busy(e.target, () => sendCommand(d, d.locked ? "unlock" : "lock")) },
        d.locked ? "Quitar pausa" : "Pausar teléfono")),
    el("div", { class: "tabs", role: "tablist" }, TABS.map(([id, label]) =>
      el("button", { role: "tab", "aria-selected": String(id === tab), onclick: () => deviceView(d, id) }, label))),
    body);
  try { body.replaceChildren(...(await renderTab(d, tab))); }
  catch (e) { body.replaceChildren(el("p", {}, "No se pudo cargar: " + e.message)); }
}

async function loadEvents(d, kinds, limit = 150) {
  const { data, error } = await sb.from("events").select("*").eq("device_id", d.id).in("kind", kinds)
    .order("occurred_at", { ascending: false }).limit(limit);
  if (error) throw error;
  const out = [];
  for (const ev of data) {
    try { out.push({ ...ev, p: await openSealed(state.key, ev.payload_enc) }); }
    catch { out.push({ ...ev, p: null }); }
  }
  return out;
}

const ALERT_TITLES = { imagen_explicita: "Imagen para adultos en pantalla", imagen_sugerente: "Imagen sugerente en pantalla",
  texto: "Palabras o búsqueda sexual", riesgo: "Posible grooming: alguien pide fotos, secretos o verse",
  amenaza: "Amenaza, chantaje o lo animan a hacerse daño", acoso: "Posible acoso (bullying)", insulto: "Malas palabras o insultos" };
const ALERT_ADVICE = {
  riesgo: "Hablá con tu hijo con calma y sin regañar: no está en problemas. No borren nada, guardá capturas. Si es un adulto o un desconocido, bloquealo y denuncialo ante el Ministerio Público.",
  amenaza: "Hablalo hoy mismo con tu hijo. Si lo chantajean con fotos, no paguen ni manden nada: guardá las pruebas y denuncialo. Si lo animan a hacerse daño, buscá apoyo del colegio o de un profesional.",
  acoso: "Preguntale cómo se siente en ese grupo. Si se repite, guardá capturas y hablalo con el colegio.",
  insulto: "Es común entre amigos a esta edad. Si se vuelve frecuente o es contra él, vale la pena platicar sobre respeto.",
};
const SEVERITY = { critical: ["Urgente", "bad"], warning: ["Revisar", ""], info: ["Para saber", "ok"] };
const FILTERS = [["todas", "Todas"], ["critical", "Urgentes"], ["warning", "Revisar"], ["info", "Para saber"]];

function alertCard(e) {
  const p = e.p || {};
  if (e.kind === "status") return el("div", { class: "ev" }, el("div", { class: "when" }, fmt(e.occurred_at)), statusText(p.event));
  const [sevLabel, sevClass] = SEVERITY[e.severity] || SEVERITY.info;
  const who = p.typed_by_child === true ? "Lo escribió tu hijo" : p.typed_by_child === false ? "Lo recibió tu hijo" : null;
  return el("div", { class: e.severity === "critical" ? "alert-crit" : "ev" },
    el("div", { class: "when" }, `${fmt(e.occurred_at)} · ${p.app || ""}`),
    el("div", { class: "row", style: "gap:6px;margin:4px 0" }, el("span", { class: "pill " + sevClass }, sevLabel), who && el("span", { class: "pill" }, who)),
    el("h3", {}, ALERT_TITLES[p.type] || "Alerta"),
    p.thumb && el("img", { class: "thumb", alt: "Miniatura difuminada de la pantalla", src: "data:image/jpeg;base64," + p.thumb }),
    p.term && el("p", { class: "small" }, "Detectado: ", el("b", {}, p.term)),
    p.from && el("p", { class: "small" }, "De: " + p.from),
    p.text && el("p", { class: "msgline small muted" }, p.text),
    ALERT_ADVICE[p.type] && el("p", { class: "small" }, "Sugerencia: " + ALERT_ADVICE[p.type]));
}

async function renderTab(d, tab) {
  if (tab === "alertas") {
    const evs = await loadEvents(d, ["alert", "status"]);
    if (!evs.length) return [el("p", { class: "muted" }, "Sin alertas. ¡Buenas noticias!")];
    const count = (f) => evs.filter((e) => e.kind === "alert" && e.severity === f).length;
    const list = el("div");
    const chips = el("div", { class: "tabs", role: "tablist", "aria-label": "Filtrar por gravedad" });
    const paint = (f) => {
      state.alertFilter = f;
      chips.replaceChildren(...FILTERS.map(([id, label]) => el("button", { role: "tab", "aria-selected": String(id === f), onclick: () => paint(id) },
        id === "todas" ? label : `${label} (${count(id)})`)));
      const shown = f === "todas" ? evs : evs.filter((e) => e.kind === "alert" && e.severity === f);
      list.replaceChildren(...(shown.length ? shown.map(alertCard) : [el("p", { class: "muted" }, "Nada en esta categoría.")]));
    };
    paint(state.alertFilter || "todas");
    return [chips, list];
  }
  if (tab === "mensajes") {
    const evs = await loadEvents(d, ["message"], 200);
    if (!evs.length) return [el("p", { class: "muted" }, "Todavía no hay mensajes. Revisá que \"Mensajes activos\" esté encendido.")];
    return evs.map((e) => {
      const p = e.p || {};
      const text = p.text ?? (p.lines || []).slice(-12).join("\n");
      return el("div", { class: "ev" }, el("div", { class: "when" }, `${fmt(e.occurred_at)} · ${p.app || ""}${p.from ? " · " + p.from : ""}`),
        el("p", { class: "msgline" }, text));
    });
  }
  if (tab === "sitios") {
    const evs = await loadEvents(d, ["web"], 300);
    if (!evs.length) return [el("p", { class: "muted" }, "Sin sitios visitados todavía.")];
    return evs.map((e) => el("div", { class: "ev" }, el("div", { class: "when" }, fmt(e.occurred_at)), el("p", { class: "msgline" }, e.p?.url || "?")));
  }
  if (tab === "apps") {
    const evs = await loadEvents(d, ["app"], 200);
    const since = Date.now() - 86400000;
    const total = {};
    for (const e of evs) if (new Date(e.occurred_at) > since) for (const [k, v] of Object.entries(e.p?.seconds || {})) total[k] = (total[k] || 0) + v;
    const rows = Object.entries(total).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return [el("p", { class: "muted" }, "Sin datos de uso en las últimas 24 horas.")];
    return [el("h3", {}, "Últimas 24 horas"), ...rows.map(([k, s]) =>
      el("div", { class: "ev spread" }, el("span", {}, k), el("b", {}, `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`)))];
  }
  if (tab === "ubicacion") {
    const evs = await loadEvents(d, ["location"], 20);
    const btn = el("button", { onclick: (e) => busy(e.target, () => sendCommand(d, "locate")) }, "Pedir ubicación ahora");
    if (!evs.length) return [btn, el("p", { class: "muted" }, "Sin ubicación todavía.")];
    return [btn, ...evs.map((e) => {
      const p = e.p || {};
      const url = `https://www.google.com/maps?q=${encodeURIComponent(p.lat)},${encodeURIComponent(p.lng)}`;
      return el("div", { class: "ev" }, el("div", { class: "when" }, fmt(e.occurred_at)),
        el("a", { href: url, target: "_blank", rel: "noopener" }, "Ver en el mapa"), ` · precisión ${Math.round(p.acc || 0)} m`);
    })];
  }
  if (tab === "reglas") return rulesView(d);
  return [];
}

function statusText(ev) {
  return ({ paired: "El celular se enlazó y aceptó el consentimiento.", accessibility_on: "La revisión de pantalla se encendió.",
    accessibility_off: "⚠️ La revisión de pantalla se apagó.", license_expired_released: "La suscripción venció y se quitaron los bloqueos." })[ev] || ev;
}

async function rulesView(d) {
  const { data: pol } = await sb.from("policies").select("*").eq("device_id", d.id).single();
  const apps = el("textarea", { id: "apps", rows: 4, placeholder: "com.zhiliaoapp.musically" }, (pol?.blocked_apps || []).join("\n"));
  const urls = el("textarea", { id: "urls", rows: 4, placeholder: "ejemplo.com" }, (pol?.url_blocklist || []).join("\n"));
  const sched = el("textarea", { id: "sched", rows: 4, placeholder: "com.zhiliaoapp.musically 16:00-18:00" },
    (pol?.app_schedules || []).map((s) => `${s.package} ${s.from}-${s.to}${s.days?.length && s.days.length < 7 ? " " + s.days.join(",") : ""}`).join("\n"));
  const screen = el("input", { id: "screen", type: "checkbox", style: "width:auto", checked: pol?.screen_check !== false });
  const lines = (t) => t.value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  return [el("form", { onsubmit: async (e) => {
    e.preventDefault();
    await busy(e.submitter, async () => {
      const schedules = lines(sched).map((l) => {
        const m = l.match(/^(\S+)\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})(?:\s+([\d,]+))?$/);
        if (!m) throw new Error("Horario mal escrito: " + l);
        const pad = (t) => t.padStart(5, "0");
        return { package: m[1], from: pad(m[2]), to: pad(m[3]), days: m[4] ? m[4].split(",").map(Number) : [1, 2, 3, 4, 5, 6, 7] };
      });
      const { error } = await sb.from("policies").update({ blocked_apps: lines(apps), url_blocklist: lines(urls),
        app_schedules: schedules, screen_check: screen.checked, updated_at: new Date().toISOString() }).eq("device_id", d.id);
      if (error) throw error;
      toast("Reglas guardadas. Llegan al teléfono en menos de un minuto.");
    });
  } },
    el("label", { for: "screen" }, screen, " Revisar la pantalla con IA"),
    field("Apps bloqueadas (una por línea, nombre del paquete)", apps),
    field("Horarios: la app solo se puede usar en ese rango. Ejemplo: com.zhiliaoapp.musically 16:00-18:00 1,2,3,4,5 (días: 1 = lunes)", sched),
    field("Sitios bloqueados en Chrome (además del filtro de adultos)", urls),
    el("button", { type: "submit", style: "margin-top:16px" }, "Guardar reglas")),
  el("hr", { style: "margin:28px 0;border:0;border-top:1px solid #DDE2DA" }),
  el("h3", {}, "Quitar Chaski de este teléfono"),
  el("p", { class: "muted small" }, "Levanta todos los bloqueos y deja desinstalar la app, sin restablecer el teléfono."),
  el("button", { class: "danger", onclick: (e) => {
    if (!confirm(`¿Seguro que querés quitar Chaski del celular de ${d.child_name}?`)) return;
    busy(e.target, async () => { await sendCommand(d, "release"); });
  } }, "Quitar Chaski")];
}

// ---------- tiempo real y notificaciones ----------
function subscribeRealtime() {
  if (channel) return;
  channel = sb.channel("family-" + state.family.id)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "events", filter: `family_id=eq.${state.family.id}` }, (msg) => {
      if (msg.new.kind === "alert") {
        const d = state.devices.find((x) => x.id === msg.new.device_id);
        toast(`Nueva alerta en el celular de ${d?.child_name || "tu hijo"}`);
        if (state.device?.id === msg.new.device_id && state.tab === "alertas") deviceView(state.device, "alertas");
      }
    })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "devices", filter: `family_id=eq.${state.family.id}` }, (msg) => {
      const i = state.devices.findIndex((x) => x.id === msg.new.id);
      if (i >= 0) state.devices[i] = msg.new;
      if (state.device?.id === msg.new.id) state.device = msg.new;
    })
    .subscribe();
}

function pushButton() {
  if (!("PushManager" in window) || !("serviceWorker" in navigator)) {
    return el("p", { class: "muted small" }, "Para recibir alertas en iPhone: abrí este panel en Safari, tocá Compartir › Agregar a inicio, y abrilo desde ahí.");
  }
  return el("button", { class: "ghost", onclick: (e) => busy(e.target, enablePush) }, "Activar alertas en este celular");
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
