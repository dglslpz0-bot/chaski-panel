// Cifrado de punta a punta del lado del papá.
// La llave privada se guarda cifrada con la "clave familiar" (PBKDF2 + AES-GCM). El servidor nunca la ve en claro.
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const RSA = { name: "RSA-OAEP", hash: "SHA-256" };

async function passKey(pass, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function newFamilyKeys(passphrase) {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]) },
    true, ["encrypt", "decrypt"]);
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await passKey(passphrase, salt), pkcs8);
  const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, RSA, false, ["decrypt"]);
  return { publicKey: b64(spki), wrapped: b64(wrapped), salt: b64(salt), iv: b64(iv), privateKey };
}

export async function unlockFamilyKey(family, passphrase) {
  const key = await passKey(passphrase, unb64(family.key_salt));
  const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(family.key_iv) }, key, unb64(family.wrapped_private_key));
  return crypto.subtle.importKey("pkcs8", pkcs8, RSA, false, ["decrypt"]);
}

export async function openSealed(privateKey, sealed) {
  const o = JSON.parse(sealed);
  const raw = await crypto.subtle.decrypt(RSA, privateKey, unb64(o.k));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv) }, aes, unb64(o.c));
  return JSON.parse(dec.decode(pt));
}

// Guarda la llave (no exportable) en este navegador para no pedir la clave cada vez.
const DB = "chaski-keys";
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("k");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function rememberKey(familyId, key) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction("k", "readwrite"); t.objectStore("k").put(key, familyId); t.oncomplete = res; t.onerror = rej; });
}
export async function recallKey(familyId) {
  const db = await idb();
  return new Promise((res) => { const r = db.transaction("k").objectStore("k").get(familyId); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
}
export async function forgetKeys() {
  const db = await idb();
  return new Promise((res) => { const t = db.transaction("k", "readwrite"); t.objectStore("k").clear(); t.oncomplete = res; });
}
