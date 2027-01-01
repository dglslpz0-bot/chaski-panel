// Service worker: recibe las notificaciones push de alertas.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// El push trae el evento cifrado; se abre aquí, en el celular del papá, con la llave guardada en este navegador.
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function savedKey(familyId) {
  return new Promise((res) => {
    const r = indexedDB.open("chaski-keys", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("k");
    r.onerror = () => res(null);
    r.onsuccess = () => {
      const g = r.result.transaction("k").objectStore("k").get(familyId);
      g.onsuccess = () => res(g.result || null); g.onerror = () => res(null);
    };
  });
}
async function openEvent(data) {
  const key = data.enc && (await savedKey(data.family_id));
  if (!key) return null;
  const o = JSON.parse(data.enc);
  const aes = await crypto.subtle.importKey("raw", await crypto.subtle.decrypt({ name: "RSA-OAEP" }, key, unb64(o.k)), "AES-GCM", false, ["decrypt"]);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv) }, aes, unb64(o.c))));
}
/** Solo llegadas, salidas y tareas muestran detalle; las alertas delicadas no, por si alguien más ve la pantalla. */
function describe(data, p) {
  const who = data.child || "Tu hijo";
  if (data.kind === "location" && p.place) return { title: `${who} ${p.event === "leave" ? "salió de" : "llegó a"} ${p.place}`, body: "Tocá para ver el mapa." };
  if (p.event === "remove_try") return { title: `${who} intentó quitar o apagar Chaski`, body: "Cerramos esa pantalla. Hablalo con calma." };
  if (p.event === "shield_off") return { title: `Se apagó una protección en el celular de ${who}`, body: "Tocá para ver cuál." };
  if (p.event === "task_done") return { title: `${who} dice que ya hizo: ${p.title}`, body: `Tocá para aprobar ${p.minutes} minutos más.` };
  return null;
}

self.addEventListener("push", (event) => {
  let data = { title: "Chaski", body: "Hay una alerta nueva", url: "./" };
  try { data = { ...data, ...event.data.json() }; } catch (_) {}
  event.waitUntil((async () => {
    let text = null;
    try { const p = await openEvent(data); text = p && describe(data, p); } catch (_) {}
    await self.registration.showNotification(text?.title || data.title, {
      body: text?.body || data.body, icon: "icon.svg", badge: "icon.svg", data: { url: data.url },
      tag: text ? "chaski-aviso-" + data.url : "chaski-alert", renotify: true,
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => {
    for (const c of list) if ("focus" in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
