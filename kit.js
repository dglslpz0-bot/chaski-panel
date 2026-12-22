// Piezas de pantalla del panel. Todo el texto entra como texto, nunca como HTML.
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}

const PATHS = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4", chat: "M4 5h16v11H10l-5 4v-4H4z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", moon: "M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10z",
  school: "M3 9l9-5 9 5-9 5zM7 11.5v5c3 2 7 2 10 0v-5M21 9v6", pause: "M8 5v14M16 5v14",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z",
  pin: "M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21zM12 7.5a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  next: "M9 5l7 7-7 7", back: "M15 5l-7 7 7 7", down: "M5 9l7 7 7-7", lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  modes: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  plus: "M12 5v14M5 12h14", check: "M5 12l5 5 9-10", image: "M4 5h16v14H4zM4 16l5-5 4 4 3-2 4 4",
  heart: "M12 20S4 15 4 9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z",
  gear: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z", alert: "M12 4l9 16H3zM12 10v4M12 17v.5",
};
export function icon(name, size = 22) {
  const NS = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true", class: "ic" })) s.setAttribute(k, v);
  p.setAttribute("d", PATHS[name]); s.append(p);
  return s;
}

export const button = (label, onclick, { kind = "", ico, ...attrs } = {}) =>
  el("button", { type: "button", class: kind || null, onclick, ...attrs }, ico && icon(ico, 20), label);
export const card = (...kids) => el("section", { class: "card" }, ...kids);
/** Cuadro de color con ícono o iniciales. tone: teal, tint, sun, night, urgent, ink, plain */
export const tile = (content, tone = "plain", extra = "") => el("span", { class: `tile ${tone} ${extra}`, "aria-hidden": "true" }, content);
export const text = (title, sub, ...more) => el("div", { class: "grow" }, el("div", { class: "t" }, title), sub && el("div", { class: "s" }, sub), ...more);
export const row = (...kids) => el("div", { class: "row" }, ...kids);
/** Renglón con ícono, título, detalle y algo a la derecha. Con onclick, todo el renglón se toca. */
export function item({ lead, title, sub, right, onclick, extra, ...attrs }) {
  const kids = [lead, text(title, sub, extra), right];
  return onclick ? el("button", { type: "button", class: "item", onclick, ...attrs }, ...kids, right === undefined && el("span", { class: "chev" }, icon("next", 20)))
    : el("div", { class: "item", ...attrs }, ...kids);
}
export const pill = (label, tone = "") => el("span", { class: `pill ${tone}` }, label);
export const note = (...kids) => el("p", { class: "note" }, ...kids);
export const warn = (...kids) => el("div", { class: "card soft-urgent" }, ...kids);

/** Interruptor. onflip(nuevoValor) guarda; si falla, vuelve como estaba. */
export function toggle(on, label, onflip) {
  const b = el("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(on), "aria-label": label, onclick: async () => {
    const want = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(want));
    if (!onflip) return;
    b.disabled = true;
    try { if ((await onflip(want)) === false) b.setAttribute("aria-checked", String(!want)); }
    catch (e) { b.setAttribute("aria-checked", String(!want)); toast(e.message || String(e)); }
    b.disabled = false;
  } }, el("span", {}));
  return b;
}
export const isOn = (t) => t.getAttribute("aria-checked") === "true";

/** Botones para elegir uno. Devuelve { node, get value } */
export function choice(options, value, { label, onpick, kind = "pick" } = {}) {
  let cur = value;
  const btns = options.map(([v, name]) => el("button", { type: "button", "aria-pressed": String(v === cur), onclick: () => {
    cur = v; btns.forEach((b, i) => b.setAttribute("aria-pressed", String(options[i][0] === v))); onpick?.(v);
  } }, name));
  return { node: el("div", { class: kind, role: "group", "aria-label": label }, btns), get value() { return cur; } };
}

const DAYS = [["L", "lunes"], ["M", "martes"], ["M", "miércoles"], ["J", "jueves"], ["V", "viernes"], ["S", "sábado"], ["D", "domingo"]];
export function dayPicker(days) {
  const on = new Set(days);
  const node = el("div", { class: "days", role: "group", "aria-label": "Días en que empieza" }, DAYS.map(([l, name], i) =>
    el("button", { type: "button", "aria-label": name, "aria-pressed": String(on.has(i + 1)), onclick: (e) => {
      if (!on.delete(i + 1)) on.add(i + 1);
      e.currentTarget.setAttribute("aria-pressed", String(on.has(i + 1)));
    } }, l)));
  return { node, get value() { return [...on].sort((a, b) => a - b); } };
}
const SHORT = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
export function daysText(days) {
  const k = [...(days || [])].sort((a, b) => a - b).join("");
  return !k || k === "1234567" ? "Todos los días" : k === "12345" ? "Lunes a viernes" : k === "67" ? "Fin de semana"
    : [...k].map((n) => SHORT[n - 1]).join(", ");
}

/** Lista de tiempos: menos errores que escribir minutos. Vacío = sin límite. */
export function timeSelect(id, value) {
  const list = [15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480, 600, 720];
  if (value != null && !list.includes(value)) list.push(value);
  return el("select", { id }, el("option", { value: "" }, "Sin límite"),
    list.sort((a, b) => a - b).map((m) => el("option", { value: m, selected: m === value }, fmtLong(m * 60))));
}
export const readTime = (s) => (s.value === "" ? null : Number(s.value));

export function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = "none"), 4000);
}
export async function busy(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(e.message || String(e)); } finally { btn.disabled = false; }
}
export const field = (label, input) => el("div", { class: "field" }, el("label", { for: input.id }, label), input);

// ---------- horas y tiempos ----------
const clock = (h, m) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
export const fmtTime = (d) => { const x = new Date(d); return clock(x.getHours(), x.getMinutes()); };
export const fmtHm = (hm) => clock(...hm.split(":").map(Number));
export const fmt = (d) => `${new Date(d).toLocaleDateString("es-GT", { day: "numeric", month: "short", year: "numeric" })}, ${fmtTime(d)}`;
export const fmtLong = (s) => { const m = Math.round(s / 60); return m < 1 ? "menos de 1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
export const ago = (d) => {
  if (!d) return "nunca";
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 2) return "ahora"; if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : fmt(d);
};

// ---------- colores e iniciales ----------
// [sobre fondo claro, sobre fondo oscuro]
const APP_COLORS = [["#D96B1F", "#F58B42"], ["#2F62C9", "#7BA4F7"], ["#17806F", "#45BBA6"], ["#7A3FA8", "#B98AE0"], ["#B23A6B", "#EE86B0"], ["#5C6B2E", "#B3C56B"]];
const OTHER = ["#68798A", "#A9B8C6"];
const hash = (s) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
/** Un color por app, sin repetir entre las primeras; las demás van en gris. */
export function appColors(pkgs) {
  const out = {}, taken = new Set();
  for (const p of pkgs) {
    if (taken.size === APP_COLORS.length) { out[p] = OTHER; continue; }
    let i = hash(p) % APP_COLORS.length;
    while (taken.has(i)) i = (i + 1) % APP_COLORS.length;
    taken.add(i); out[p] = APP_COLORS[i];
  }
  return out;
}
export const appTile = (name, color) => {
  const n = tile(initials(name)); n.style.background = color; n.style.color = "#fff"; return n;
};
export function initials(name) {
  const w = String(name || "?").replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || "?") + (w[1]?.[0] || "")).toUpperCase();
}
const FACES = ["tint", "sun-l", "night-l", "plain"];
export const face = (name) => tile(initials(name), FACES[hash(name) % FACES.length], "round");

// ---------- tiempo usado ----------
export function bar(used, limit, color) {
  const p = Math.min(100, Math.round(used / Math.max(limit, 1) * 100));
  const fill = el("span"); fill.style.width = p + "%"; if (color) fill.style.background = color;
  return el("div", { class: "bar", role: "progressbar", "aria-label": "Tiempo usado", "aria-valuenow": p, "aria-valuemin": 0, "aria-valuemax": 100 }, fill);
}

export const modeLook = (m) => m.id === "noche" ? { ico: "moon", tone: "night" } : m.id === "colegio" ? { ico: "school", tone: "sun" } : { ico: "clock", tone: "teal" };

/**
 * La cinta del día: 24 horas con los modos de fondo y el uso encima.
 * segs: [{ from, to, color }] en minutos desde la medianoche.
 */
export function ribbon({ segs = [], bands = [], now, label, axis = true, thin = false }) {
  const strip = el("div", { class: "strip" + (thin ? " thin" : ""), role: "img", "aria-label": label });
  const put = (cls, from, to, color) => {
    const n = el("i", { class: cls });
    n.style.left = from / 14.4 + "%"; n.style.width = (to - from) / 14.4 + "%"; if (color) n.style.background = color;
    strip.append(n);
  };
  bands.forEach((b) => put("band " + modeLook(b.mode).tone, b.from, b.to));
  segs.forEach((s) => put("seg", s.from, s.to, s.color));
  if (now != null) put("now", now, now);
  return el("div", { class: "ribbon" }, strip, axis && el("div", { class: "axis", "aria-hidden": "true" }, ["12 am", "6 am", "12 pm", "6 pm", "12 am"].map((x) => el("span", {}, x))));
}
export const legend = (bands) => {
  const names = new Map(bands.map((b) => [b.mode.name, modeLook(b.mode).tone]));
  return names.size > 0 && el("div", { class: "legend" }, [...names].map(([n, tone]) => el("span", {}, el("i", { class: "band " + tone }), n)));
};
/** Minutos del día para la cinta. Usa la hora del reloj, también en días con cambio de horario. */
export const minuteOf = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
export const toSegs = (ranges, color) => ranges.map((r) => ({ from: minuteOf(r.from), to: minuteOf(r.to) || 1440, color }));

/** Encabezado de una pantalla de detalle, con flecha para volver. */
export const backHead = (title, onback, right) => el("header", { class: "head" },
  el("button", { type: "button", class: "iconbtn", "aria-label": "Volver", onclick: onback }, icon("back", 24)), el("h1", {}, title), right);
