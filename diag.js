// Uzaktan tanı: durum, mikrofon sağlığı, uyandırma skorları ve hatalar /api/log'a gider.
import { memId } from "./sync.js";
import { API } from "./store.js";
const q = [];
export function dlog(kind, data) {
  q.push({ t: new Date().toISOString().slice(11, 19), ua: /iPad|iPhone|Macintosh/.test(navigator.userAgent) ? "ipad" : "pc", kind, ...data });
  if (q.length > 300) q.splice(0, q.length - 300);
}
async function flush() {
  if (!q.length) return;
  const id = await memId().catch(() => null);
  if (!id) return;
  const batch = q.splice(0);
  // Başka kökenden (GitHub Pages) no-cors POST: cevap okunamaz ama kayıt Netlify'a ulaşır (CORS izni gerekmez)
  try { await fetch(`${API}/api/log?id=${id}`, { method: "POST", body: JSON.stringify(batch.slice(-150)), ...(API ? { mode: "no-cors" } : {}) }); }
  catch { q.unshift(...batch); }
}
setInterval(flush, 60000);   // Netlify ücretsiz kotası: ayda 125 bin çağrı; dakikada 1 = ~43 bin
window.addEventListener("error", (e) => dlog("hata", { msg: String(e.message).slice(0, 300) }));
window.addEventListener("unhandledrejection", (e) => dlog("hata", { msg: String(e.reason?.message || e.reason).slice(0, 300) }));
const w = console.warn.bind(console);
console.warn = (...a) => { dlog("uyari", { msg: a.map((x) => String(x?.message || x)).join(" ").slice(0, 300) }); w(...a); };
window.__dlog = dlog;
