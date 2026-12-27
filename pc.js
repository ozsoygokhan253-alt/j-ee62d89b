// Bilgisayar köprüsü: komutu şifreleyip PC'nin Cloudflare tünel adresine gönderir; PC çalıştırıp şifreli cevap döner.
// Anahtar ve kanal adı Gemini anahtarından türetilir; ayrıca bir şey girmeye gerek yok.
import { settings } from "./store.js";

const NTFY = "https://ntfy.sh";
let cache = null;
async function keys() {
  const gk = settings.get().geminiKey;
  if (!gk) throw new Error("Gemini anahtarı yok");
  if (cache?.gk === gk) return cache;
  const h = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const key = await crypto.subtle.importKey("raw", await h("jarvis-pc-v1:" + gk), "AES-GCM", false, ["encrypt", "decrypt"]);
  const base = [...await h("jarvis-pc-topic:" + gk)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
  return (cache = { gk, key, urlTopic: `jv${base}u` });
}
const b64 = (u) => btoa(String.fromCharCode(...u));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function decrypt(k, text) {
  const raw = unb64(text.trim());
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, k.key, raw.slice(12));
  return JSON.parse(new TextDecoder().decode(pt));
}
// PC'nin güncel tünel adresi (PC her açılışta yenisini şifreli olarak ntfy'ye bırakır)
let pcUrl = null, pcUrlAt = 0;
async function findPc(k, fresh) {
  if (pcUrl && !fresh && Date.now() - pcUrlAt < 30 * 60000) return pcUrl;
  const r = await fetch(`${NTFY}/${k.urlTopic}/json?poll=1&since=all`, { cache: "no-store" });
  let best = null;
  for (const line of (await r.text()).split("\n")) {
    try { const m = JSON.parse(line); if (m.event !== "message") continue; const x = await decrypt(k, m.message); if (!best || x.ts > best.ts) best = x; } catch {}
  }
  pcUrl = best?.url || null; pcUrlAt = Date.now();
  return pcUrl;
}

export async function pcCommand(action, args = {}, timeoutMs = 10000) {
  const k = await keys();
  const send = async (url) => {
    const id = crypto.randomUUID();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.key,
      new TextEncoder().encode(JSON.stringify({ id, ts: Date.now(), action, args }))));
    const body = new Uint8Array(12 + ct.length); body.set(iv); body.set(ct, 12);
    const r = await fetch(url, { method: "POST", body: b64(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const x = await decrypt(k, await r.text());
    return x.result;
  };
  try {
    let url = await findPc(k);
    if (!url) return { error: "Bilgisayar kapalı ya da Jarvis köprüsü çalışmıyor", bilgisayar_acik: false };
    try { return await send(url); }
    catch {
      const fresh = await findPc(k, true);   // PC yeniden başlamış olabilir: yeni adresi dene
      if (!fresh || fresh === url) throw new Error("ulaşılamadı");
      return await send(fresh);
    }
  } catch (e) {
    return { error: "Bilgisayar kapalı ya da Jarvis köprüsü çalışmıyor", bilgisayar_acik: false, ayrinti: e.message };
  }
}

// Köprünün sunduğu dosya (ör. bitmiş video) için tam adres
export async function pcFileUrl(p) {
  const u = await findPc(await keys());
  return u ? u.replace(/\/$/, "") + p : null;
}
