// Datos del historial, sin nada de pantalla: agrupa mensajes por contacto y uso de apps por tramos.
// Todo corre en el navegador del papá, después de descifrar. El servidor nunca ve esto.

const strip = (s) => (s || "").normalize("NFD").replace(/\p{M}+/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
const pad = (n) => String(n).padStart(2, "0");
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hourMin = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const cleanTitle = (s) => (s || "").replace(/\s*\(\d+\s*(mensajes?|messages?|nuevos?|new)[^)]*\)/i, "").trim();

// Avisos y botones de las apps que las versiones viejas de Chaski guardaban como si fueran mensajes
const NOTICE = /^(\d+ (mensajes?|messages?|chats?|notificaci|llamadas?).*|(buscando|comprobando|checking for).*(mensajes|messages).*|whatsapp web.*|copia de seguridad.*|backup.*|(llamada|videollamada) (de voz )?(entrante|en curso).*|sonando.*|ringing.*)$/;

export const MINE = "Tu hijo";

/** Un evento descifrado -> mensajes sueltos { app, chat, from, text, t, approx, out } */
export function eventMessages(e) {
  const p = e.p;
  if (!p) return [];
  const seenAt = new Date(e.occurred_at).getTime();
  const app = p.app || "";
  if (Array.isArray(p.msgs)) {
    const chat = cleanTitle(p.chat);
    return p.msgs.filter((m) => m.text && !NOTICE.test(strip(m.text))).map((m) => {
      let t = m.t, approx = false;
      if (!t) {
        // Leído de la pantalla: la hora viene en el mensaje; el día, solo si se veía el separador.
        const at = m.hm ? new Date(`${m.date || dayKey(seenAt)}T${m.hm}:00`).getTime() : seenAt;
        const future = at > seenAt + 60000;
        t = future ? seenAt : at;
        approx = !m.hm || !m.date || future;
      }
      return { app, chat, from: m.out ? MINE : (cleanTitle(m.from) || chat), text: m.text, t, approx, hm: m.hm, out: !!m.out };
    });
  }
  // Formato de la versión 0.2.0
  if (p.text != null) {
    if (!p.text.trim() || NOTICE.test(strip(p.text))) return [];
    let chat = cleanTitle(p.from), from = chat;
    const g = /^WhatsApp/.test(app) && chat.match(/^(.+?): (.+)$/); // "Grupo: Persona"
    if (g) { chat = cleanTitle(g[1]); from = g[2]; }
    return [{ app, chat, from, text: p.text, t: seenAt, approx: false, out: false }];
  }
  return []; // capturas viejas de pantalla completa: mezclan botones y chats, sin contacto ni hora
}

/** Mensajes sin repetir, agrupados por contacto. El contacto con lo más reciente va primero. */
export function groupByContact(events) {
  const chats = new Map();
  const all = events.flatMap(eventMessages);
  // Primero los de hora exacta: si el mismo mensaje también se leyó de la pantalla, gana el exacto.
  all.sort((a, b) => a.approx - b.approx || a.t - b.t);
  for (const m of all) {
    const key = `${m.app}|${strip(m.chat)}`;
    let c = chats.get(key);
    if (!c) chats.set(key, c = { key, app: m.app, name: m.chat || `Sin nombre (${m.app})`, messages: [], index: new Map() });
    const same = `${m.out}|${strip(m.text)}`;
    const prev = c.index.get(same) || [];
    if (prev.some((x) => isRepeat(x, m))) continue;
    prev.push(m); c.index.set(same, prev); c.messages.push(m);
  }
  return [...chats.values()].map(({ index, ...c }) => {
    c.messages.sort((a, b) => a.t - b.t);
    c.last = c.messages.at(-1);
    return c;
  }).sort((a, b) => b.last.t - a.last.t);
}

function isRepeat(a, b) {
  if (a.approx || b.approx) {
    if (a.hm || b.hm) return (a.hm || hourMin(a.t)) === (b.hm || hourMin(b.t));
    return Math.abs(a.t - b.t) < 12 * 3600000; // sin hora en pantalla: el mismo texto el mismo rato es el mismo mensaje
  }
  return Math.abs(a.t - b.t) < 2 * 60000;
}

/** [{ day: "2026-12-21", messages: [...] }] con el día más reciente primero. */
export function byDay(messages) {
  const days = new Map();
  for (const m of messages) { const k = dayKey(m.t); if (!days.has(k)) days.set(k, []); days.get(k).push(m); }
  return [...days].map(([day, list]) => ({ day, messages: list })).sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** Nombre visible de cada app, aprendido de lo que manda el teléfono: { "com.pixonic.wwr": "War Robots" } */
export function appLabels(events) {
  const out = {};
  for (const e of events) for (const [k, v] of Object.entries(e.p?.labels || {})) if (!out[k]) out[k] = v;
  return out;
}

const JOIN = 5 * 60000; // pausas de menos de 5 minutos se muestran como un solo tramo

/**
 * Uso de un día: [{ pkg, name, seconds, ranges: [{ from, to }], approx }] de más a menos usado.
 * approx: lo mandó una versión vieja, que solo sabía el total de cada 15 minutos.
 */
export function usageOfDay(events, day, labels = appLabels(events)) {
  const start = new Date(day + "T00:00:00").getTime();
  const next = new Date(start); next.setDate(next.getDate() + 1);
  const end = next.getTime();
  const apps = new Map();
  const add = (pkg, from, to, seconds, approx) => {
    const f = Math.max(from, start), t = Math.min(to, end);
    if (t <= f) return;
    if (!apps.has(pkg)) apps.set(pkg, { pkg, name: labels[pkg] || pkg, seconds: 0, ranges: [], approx: false });
    const a = apps.get(pkg);
    a.seconds += seconds * (t - f) / (to - from); a.ranges.push({ from: f, to: t }); a.approx ||= approx;
  };
  for (const e of events) {
    const p = e.p;
    if (!p) continue;
    if (Array.isArray(p.sessions)) for (const s of p.sessions) add(s.p, s.f, s.t, (s.t - s.f) / 1000, false);
    else if (p.from && p.to > p.from) for (const [pkg, s] of Object.entries(p.seconds || {})) add(pkg, p.from, p.to, s, true);
  }
  for (const a of apps.values()) {
    a.ranges.sort((x, y) => x.from - y.from);
    a.ranges = a.ranges.reduce((acc, r) => {
      const l = acc.at(-1);
      if (l && r.from - l.to < JOIN) l.to = Math.max(l.to, r.to); else acc.push({ ...r });
      return acc;
    }, []);
  }
  return [...apps.values()].sort((a, b) => b.seconds - a.seconds);
}

/** Modo activo ahora según las reglas: { mode, start, until } o null. Misma cuenta que Modes.kt en el teléfono. */
export function activeMode(modes, now = new Date()) {
  let best = null;
  for (const m of modes || []) {
    if (!m.enabled || m.from === m.to) continue;
    for (const back of [0, 1]) {
      const d = new Date(now); d.setDate(d.getDate() - back);
      if (!m.days.includes(d.getDay() || 7)) continue;
      const at = (hm, add) => { const x = new Date(d); x.setDate(x.getDate() + add); x.setHours(...hm.split(":").map(Number), 0, 0); return x; };
      const start = at(m.from, 0), until = at(m.to, m.to > m.from ? 0 : 1);
      if (now >= start && now < until && (!best || until > best.until)) best = { mode: m, start, until };
    }
  }
  return best;
}

/** "0.3.0" es al menos "0.3.0" */
export function versionAtLeast(have, need) {
  const a = (have || "0").split(".").map(Number), b = need.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return true;
}

/** Texto que la versión 0.2.0 leía de la pantalla completa, sin contacto. Solo líneas nuevas. [{ app, t, lines }] */
export function legacyScreenText(events) {
  const seen = new Set();
  const out = [];
  const old = events.filter((e) => Array.isArray(e.p?.lines)).sort((a, b) => new Date(a.occurred_at) - new Date(b.occurred_at));
  for (const e of old) {
    const lines = e.p.lines.filter((l) => {
      const s = strip(l), key = `${e.p.app}|${s}`;
      if (s.length < 3 || /^[\d\W_]*(?:[ap]\W*m\W*)?$/.test(s) || NOTICE.test(s) || seen.has(key)) return false;
      seen.add(key); return true;
    });
    if (lines.length) out.push({ app: e.p.app || "", t: new Date(e.occurred_at).getTime(), lines });
  }
  return out.reverse();
}

/** Próximo modo que va a empezar, dentro de una semana: { mode, start } o null. */
export function nextMode(modes, now = new Date()) {
  let best = null;
  for (const m of modes || []) {
    if (!m.enabled || m.from === m.to) continue;
    for (let i = 0; i <= 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      if (!m.days.includes(d.getDay() || 7)) continue;
      d.setHours(...m.from.split(":").map(Number), 0, 0);
      if (d <= now) continue;
      if (!best || d < best.start) best = { mode: m, start: d };
      break;
    }
  }
  return best;
}

const mins = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

/** Franjas de los modos encendidos en un día, en minutos desde la medianoche: [{ mode, from, to }] */
export function modeBands(modes, day) {
  const out = [];
  const wd = new Date(day + "T12:00:00").getDay() || 7, before = wd === 1 ? 7 : wd - 1;
  for (const mode of modes || []) {
    if (!mode.enabled || mode.from === mode.to) continue;
    const from = mins(mode.from), to = mins(mode.to);
    if (to > from) { if (mode.days.includes(wd)) out.push({ mode, from, to }); continue; }
    if (to > 0 && mode.days.includes(before)) out.push({ mode, from: 0, to });
    if (mode.days.includes(wd)) out.push({ mode, from, to: 1440 });
  }
  return out;
}

/**
 * Límite de hoy en segundos (con los minutos extra que ya se dieron) o null si no hay.
 * extras: los args de los comandos add_time. pkg vacío = todo el teléfono.
 */
export function limitToday(limits, extras, day, pkg = "") {
  const rule = pkg ? limits?.apps?.find((a) => a.package === pkg) : limits?.total;
  const weekend = [0, 6].includes(new Date(day + "T12:00:00").getDay());
  const base = weekend ? rule?.weekend : rule?.week;
  if (base == null) return null;
  return (base + (extras || []).filter((x) => x?.day === day && (x.package || "") === pkg).reduce((n, x) => n + x.minutes, 0)) * 60;
}

/** El lugar guardado donde cae una ubicación, o null. */
export function placeAt(places, lat, lng) {
  const r = Math.PI / 180;
  const dist = (p) => 12742000 * Math.asin(Math.sqrt(Math.sin((p.lat - lat) * r / 2) ** 2
    + Math.cos(lat * r) * Math.cos(p.lat * r) * Math.sin((p.lng - lng) * r / 2) ** 2));
  return (places || []).filter((p) => dist(p) <= p.radius).sort((a, b) => dist(a) - dist(b))[0] || null;
}

/** Tareas que el hijo marcó hoy y todavía nadie aprobó. */
export function pendingTasks(statusEvents, extras, day) {
  const seen = new Set((extras || []).filter((x) => x?.day === day && x.task).map((x) => x.task));
  return statusEvents.map((e) => e.p).filter((p) => p?.event === "task_done" && p.day === day && !seen.has(p.task) && seen.add(p.task));
}

/** ¿Es el chat del que habla una alerta? */
export const sameChat = (alert, chat) => !!alert?.from && alert.app === chat.app && strip(cleanTitle(alert.from)) === strip(chat.name);
export const matches = (chat, q) => { const s = strip(q); return !s || strip(chat.name).includes(s) || chat.messages.some((m) => strip(m.text).includes(s)); };

/** Un sitio visitado en palabras: { host, text } */
export function describeSite(raw) {
  const url = /^[a-z]+:\/\//i.test(raw) ? raw : "https://" + raw;
  try {
    const u = new URL(url), host = u.hostname.replace(/^(www|m)\./, "");
    const q = u.searchParams.get("q") || u.searchParams.get("search_query");
    let path = u.pathname;
    try { path = decodeURIComponent(path); } catch { /* dirección mal escrita */ }
    return { host, text: q ? `Buscó: ${q}` : path === "/" ? "Página principal" : path.slice(1).replace(/[_/]+/g, " ").trim() };
  } catch { return { host: raw, text: "" }; }
}

// ---------- alertas ----------
/** Solo direcciones web normales; cualquier otra cosa (javascript:, intent:...) no se muestra como enlace. */
export function safeLink(s) {
  try { const u = new URL(s); return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
/** De 0 a 100. Las versiones anteriores mandaban cada clase por separado. */
export const sureOf = (p) => p.score ?? Math.min(100, Math.floor(100 * (p.type === "imagen_sugerente" ? p.sexy || 0 : (p.porn || 0) + (p.hentai || 0))));
export const sureText = (n) => `${n >= 92 ? "Alta" : n >= 80 ? "Media" : "Baja"} (${n} de 100). Se puede equivocar.`;
