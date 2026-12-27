// Hafızanın bulut yedeği (Netlify Blobs). Kimlik, Gemini anahtarının SHA-256 özetidir:
// anahtar sunucuya gitmez; iPad sıfırlansa bile aynı anahtar girilince hafıza geri gelir.
import { K, settings } from "./store.js";

const KEYS = [K.notes, K.reminders, K.history, K.archive];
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

/** Açılışta: buluttaki daha yeniyse (ya da cihaz boşsa) onu yükle. true = yüklendi. */
export async function pull() {
  const id = await memId(); if (!id) return false;
  try {
    const r = await fetch(`/api/memory?id=${id}`, { cache: "no-store" });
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
  } catch (e) { console.warn("hafıza indirilemedi", e); }
  return false;
}

export async function push() {
  const id = await memId(); if (!id) return;
  if (!ready) { await pull(); if (!ready) return; }   // önce buluttakini oku: boş cihaz dolu yedeği ezmesin
  try {
    const r = await fetch(`/api/memory?id=${id}`, { method: "PUT", body: JSON.stringify(snapshot()), headers: { "content-type": "application/json" } });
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
