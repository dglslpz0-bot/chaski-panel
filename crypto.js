// Cifrado de punta a punta del lado del papá.
// La llave privada se guarda cifrada con la "clave familiar" (PBKDF2 + AES-GCM). El servidor nunca la ve en claro.
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(Array.from(new Uint8Array(buf), (c) => String.fromCharCode(c)).join(""));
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

async function unwrap(row, passphrase) {
  const key = await passKey(passphrase, unb64(row.key_salt));
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(row.key_iv) }, key, unb64(row.wrapped_private_key));
}

/** Pasa la llave de la familia de una clave a otra: para invitar a un adulto y para que él ponga la suya. */
export async function rewrapFamilyKey(row, fromPass, toPass) {
  const pkcs8 = await unwrap(row, fromPass);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await passKey(toPass, salt), pkcs8);
  return { wrapped: b64(wrapped), salt: b64(salt), iv: b64(iv) };
}

/** Secreto de 128 bits para el enlace de invitación. */
export const newSecret = () => b64(crypto.getRandomValues(new Uint8Array(16))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Cifra para una llave pública (la del teléfono o la de la familia). Lo abre Crypto.open en Android u openSealed aquí. */
export async function seal(obj, publicKeyB64) {
  const pub = await crypto.subtle.importKey("spki", unb64(publicKeyB64), RSA, false, ["encrypt"]);
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, enc.encode(JSON.stringify(obj)));
  const k = await crypto.subtle.encrypt(RSA, pub, await crypto.subtle.exportKey("raw", aes));
  return JSON.stringify({ v: 1, k: b64(k), iv: b64(iv), c: b64(c) });
}

export async function unlockFamilyKey(row, passphrase) {
  const pkcs8 = await unwrap(row, passphrase);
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
