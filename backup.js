// Hafıza yedeği: notlar, konuşma arşivi, liste, hatırlatmalar ve İngilizce kurs ilerlemesi
// PC açıkken bilgisayara (şifreli köprü) yedeklenir; iPad'deki veri silinirse açılışta geri yüklenir.
import { pcCommand } from "./pc.js";
const KEYS = ["jarvis.notes", "jarvis.archive", "jarvis.todo", "jarvis.reminders", "jarvis.kurs", "jarvis.stats"];
let t = null, last = 0;
const snapshot = () => Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v));
async function push() {
  const r = await pcCommand("hafiza_yedek", { veri: snapshot() }, 20000);
  if (r?.ok) last = Date.now();
}
export function initBackup() {
  window.addEventListener("jarvis-changed", (e) => { if (!KEYS.includes(e.detail)) return; clearTimeout(t); t = setTimeout(() => push().catch(() => {}), Date.now() - last > 10 * 60000 ? 15000 : 120000); });
  setTimeout(async () => {
    const emptyHere = !localStorage.getItem("jarvis.notes") && !localStorage.getItem("jarvis.archive");
    if (emptyHere) {
      const r = await pcCommand("hafiza_yedek", {}, 20000).catch(() => null);
      if (r?.veri) { for (const [k, v] of Object.entries(r.veri)) if (!localStorage.getItem(k)) localStorage.setItem(k, v); window.dispatchEvent(new CustomEvent("jarvis-changed", { detail: "jarvis.notes" })); }
    } else push().catch(() => {});
  }, 10000);
  setInterval(() => push().catch(() => {}), 60 * 60000);
}
