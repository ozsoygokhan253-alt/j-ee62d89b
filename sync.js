// Hafızanın bulut yedeği (Netlify Blobs). Kimlik, Gemini anahtarının SHA-256 özetidir:
// anahtar sunucuya gitmez; iPad sıfırlansa bile aynı anahtar girilince hafıza geri gelir.
import { K, settings, API } from "./store.js";

const KEYS = [K.notes, K.reminders, K.history, K.archive, K.todo];
const STAMP = "jarvis.syncStamp";
let timer = null, idCache = null, ready = false;   // ready: bu oturumda buluttaki hal en az bir kez okundu

export async function memId() {
  const key = settings.get().geminiKey;
  if (!key) return null;
  if (idCache?.key === key) return idCache.id;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("jarvis-memory-v1:" + key));
  const id = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  idCache = { key, id };
  return id;
}

function snapshot() {
  const data = {};
  for (const k of KEYS) data[k] = localStorage.getItem(k);
  const { geminiKey, ...rest } = settings.get();      // anahtar yedeğe girmez
  data[K.settings] = JSON.stringify(rest);
  return { stamp: Number(localStorage.getItem(STAMP) || 0), data };
}

const isEmpty = () => KEYS.every((k) => { const v = localStorage.getItem(k); return !v || v === "[]"; });

// Taşıma tohumu: site yeni bir adrese taşındığında eski hafıza, Gemini anahtarıyla şifrelenmiş
// mem.enc dosyasında gelir (anahtarı bilmeyen okuyamaz). Cihaz boşsa bir kez yüklenir.
async function seedKey() {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("jarvis-seed-v1:" + settings.get().geminiKey));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function loadSeed() {
  if (!isEmpty() || !settings.get().geminiKey || localStorage.getItem("jarvis.seeded")) return false;
  try {
    const r = await fetch("mem.enc", { cache: "no-store" });
    if (!r.ok) return false;
    const { iv, ct } = await r.json();
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await seedKey(), unb64(ct));
    const remote = JSON.parse(new TextDecoder().decode(plain));
    for (const k of KEYS) { const v = remote.data?.[k]; if (v != null) localStorage.setItem(k, v); }
    if (remote.data?.[K.settings]) {
      const key = settings.get().geminiKey;
      localStorage.setItem(K.settings, JSON.stringify({ ...JSON.parse(remote.data[K.settings]), geminiKey: key }));
    }
    localStorage.setItem(STAMP, String(remote.stamp || Date.now()));
    localStorage.setItem("jarvis.seeded", "1");
    return true;
  } catch (e) { console.warn("hafıza tohumu açılamadı", e); return false; }
}

/** Açılışta: buluttaki daha yeniyse (ya da cihaz boşsa) onu yükle. true = yüklendi. */
export async function pull() {
  const id = await memId(); if (!id) return false;
  if (await loadSeed()) return true;
  if (Date.now() < failUntil) return false;   // bulut ulaşılamıyorsa her değişiklikte tekrar deneme
  try {
    const r = await fetch(`${API}/api/memory?id=${id}`, { cache: "no-store" });
    if (!r.ok) return false;
    const remote = await r.json();
    ready = true;
    if (!remote?.data) { if (!isEmpty()) push(); return false; }
    const local = Number(localStorage.getItem(STAMP) || 0);
    if (isEmpty() || remote.stamp > local) {
      for (const k of KEYS) { const v = remote.data[k]; if (v != null) localStorage.setItem(k, v); }
      if (remote.data[K.settings]) {
        const key = settings.get().geminiKey;
        localStorage.setItem(K.settings, JSON.stringify({ ...JSON.parse(remote.data[K.settings]), geminiKey: key }));
      }
      localStorage.setItem(STAMP, String(remote.stamp));
      return true;
    }
    if (local > remote.stamp) push();
  } catch (e) { if (!failUntil) console.warn("hafıza indirilemedi", e); failUntil = Date.now() + 30 * 60000; }
  return false;
}
let failUntil = 0;

export async function push() {
  const id = await memId(); if (!id) return;
  if (!ready) { await pull(); if (!ready) return; }   // önce buluttakini oku: boş cihaz dolu yedeği ezmesin
  try {
    const r = await fetch(`${API}/api/memory?id=${id}`, { method: "PUT", body: JSON.stringify(snapshot()), headers: { "content-type": "application/json" } });
    if (r.ok) lastOk = Date.now();
  } catch (e) { console.warn("hafıza yedeklenemedi", e); }
}
export let lastOk = 0;

// Her değişiklikten 3 sn sonra yedekle
window.addEventListener("jarvis-changed", (e) => {
  if (e.detail === STAMP) return;
  if (KEYS.includes(e.detail)) {
    localStorage.setItem(STAMP, String(Date.now()));
    clearTimeout(timer); timer = setTimeout(push, 3000);
  }
});

// Tarayıcıdan verinin silinmemesini iste (iOS ana ekran uygulamalarında genelde zaten kalıcı)
navigator.storage?.persist?.().catch(() => {});
