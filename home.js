// Akıllı ev: SmartThings'e bağlı tüm cihazlar (eWeLink soba, Matter ile eklenen Dyson, priz, lamba…), PC'siz.
import { st } from "./tv.js";
const norm = (t) => String(t || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
let cache = null, cacheAt = 0;
async function devices() {
  if (cache && Date.now() - cacheAt < 10 * 60000) return cache;
  const r = await st("/devices");
  cache = (r.items || []).map((d) => ({ id: d.deviceId, ad: d.label || d.name, tip: d.ocf?.deviceType || d.deviceTypeName || "",
    yetenek: [...new Set((d.components || []).flatMap((c) => c.capabilities.map((x) => x.id)))],
    // aç/kapa hangi bileşende? (bazı eWeLink cihazlarında "main" dışında)
    swComp: (d.components || []).find((c) => c.capabilities.some((x) => x.id === "switch"))?.id || "main" }));
  cacheAt = Date.now();
  try { localStorage.setItem("jarvis.devices", JSON.stringify(cache.map((d) => ({ ad: d.ad, tip: d.tip, sw: d.yetenek.includes("switch"), ac: d.yetenek.includes("airConditionerMode") })))); } catch {}
  return cache;
}
// Sistem istemi için: evdeki cihazların gerçek adları (eşzamanlı, son bilinen liste)
export function knownDevicesText() {
  try {
    const l = JSON.parse(localStorage.getItem("jarvis.devices") || "[]");
    const mem = JSON.parse(localStorage.getItem("jarvis.homeAlias") || "{}");
    if (!l.length) return "";
    const tur = (d) => /tv/i.test(d.tip) ? "televizyon" : d.ac ? "klima" : /switch|plug/i.test(d.tip) ? "aç/kapa cihazı (soba olabilir)" : (d.tip || "cihaz");
    const al = Object.entries(mem).slice(0, 10).map(([k]) => k).join(", ");
    return `Evdeki SmartThings cihazları (gerçek adlarıyla; smart_home'a bu adları ver): ${l.map((d) => `"${d.ad}" (${tur(d)})`).join(", ")}. Sahibi soba derken TV olmayan aç/kapa cihazını kastediyor.${al ? " Daha önce eşleşen adlar: " + al + "." : ""} Dyson hava temizleyici ayrıca bilgisayar üzerinden yönetilir.`;
  } catch { return ""; }
}
export async function warmDevices() { try { cache = null; await devices(); } catch {} }
export async function deviceDump() { try { return (await devices()).map((d) => `${d.ad} [${d.swComp}] ${d.yetenek.filter((c) => !/^(healthCheck|refresh|ocf|execute)/.test(c)).slice(0, 6).join(",")}`).join(" | ").slice(0, 600); } catch (e) { return "hata: " + e.message; } }
// Günlük adlar → cihaz adında/türünde aranacak kelimeler
const ALIAS = [
  [/soba|isitici|heater|ufo|kalorifer/, /soba|isitici|heater|ufo|radiator|kalorifer|heat|sonoff|ewelink|switch|priz|plug/],
  [/klima|air ?con|ac\b/, /klima|air ?con|conditioner|ac\b|switchbot|midea|bosch/],
  [/tv|televizyon/, /tv|televizyon|samsung|qled|oled|crystal/],
  [/lamba|isik|ampul/, /lamba|isik|ampul|light|bulb|lamp/],
];
const LS = "jarvis.homeAlias";
export async function find(name) {
  const l = await devices(), k = norm(name);
  if (!k) return null;
  // Daha önce bu ad için doğru bulunan cihaz
  const mem = JSON.parse(localStorage.getItem(LS) || "{}");
  if (mem[k]) { const d = l.find((x) => x.id === mem[k]); if (d) return d; }
  const d = find0(l, k);
  if (d) { mem[k] = d.id; localStorage.setItem(LS, JSON.stringify(mem)); }
  return d;
}
function find0(l, k) {
  const direct = find1(l, k);
  if (direct) return direct;
  for (const [a, b] of ALIAS) if (a.test(k)) {
    const c = l.filter((d) => b.test(norm(d.ad + " " + d.tip)) && !/tv|televizyon/.test(norm(d.ad + " " + d.tip)) === !/tv|televizyon/.test(k));
    if (c.length) return c.find((d) => d.yetenek.includes("switch")) || c[0];
  }
  // Soba/ısıtıcı gibi tek düğmeli cihaz: TV dışında aç/kapalı olan tek cihaz varsa o
  if (/soba|isitici|ufo/.test(k)) {
    const sw = l.filter((d) => d.yetenek.includes("switch") && !d.yetenek.some((c) => /^(tvChannel|samsungvd|mediaInputSource|audioVolume)/.test(c)));
    if (sw.length === 1) return sw[0];
  }
  return null;
}
function find1(l, k) {
  const words = k.split(" ").filter((w) => w.length > 2);
  return l.find((d) => norm(d.ad) === k) || l.find((d) => norm(d.ad).includes(k) || k.includes(norm(d.ad)))
    || l.map((d) => [words.filter((w) => norm(d.ad + " " + d.tip).includes(w)).length, d]).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0]?.[1] || null;
}
import { pcCommand } from "./pc.js";
async function dyson(op, value) {
  const r = await pcCommand("dyson", { op, value }, 30000);
  if (r?.bilgisayar_acik === false) return { error: "Dyson'ı şimdilik bilgisayar üzerinden yönetiyorum; bilgisayar kapalı." };
  return r;
}
const send = (id, capability, command, args = [], component = "main") => st(`/devices/${id}/commands`, { method: "POST", body: JSON.stringify({ commands: [{ component, capability, command, arguments: args }] }) });
const log = (x) => { try { window.__dlog?.("home", x); } catch {} };
async function status(d) {
  const s = (await st(`/devices/${d.id}/status`))?.components?.main || {}, h = await st(`/devices/${d.id}/health`);
  const v = (cap, attr) => s[cap]?.[attr]?.value;
  return { ad: d.ad, cevrimici: h?.state !== "OFFLINE", acik: v("switch", "switch"), sicaklik: v("temperatureMeasurement", "temperature"),
    hedef_sicaklik: v("thermostatCoolingSetpoint", "coolingSetpoint") ?? v("thermostatHeatingSetpoint", "heatingSetpoint"), fan: v("fanSpeed", "fanSpeed") ?? v("airConditionerFanMode", "fanMode"),
    hava_kalitesi: v("airQualitySensor", "airQuality") ?? v("dustSensor", "fineDustLevel"), pm25: v("fineDustSensor", "fineDustLevel"), nem: v("relativeHumidityMeasurement", "humidity"),
    guc_w: v("powerMeter", "power"), mod: v("airConditionerMode", "airConditionerMode") ?? v("airPurifierFanMode", "airPurifierFanMode") ?? v("thermostatMode", "thermostatMode") };
}
export async function homeControl({ op, device, value, deviceId }) {
  try {
    if (["auto", "night", "humidify", "humidity", "oscillation"].includes(op)) return await dyson(op, value);
    if (op === "list") return { dyson: "Dyson hava temizleyici + nemlendirici (bilgisayar açıkken)", cihazlar: (await devices()).map((d) => ({ ad: d.ad, tur: d.tip, yapabildikleri: d.yetenek.filter((c) => !/^(healthCheck|refresh|ocf|execute|custom\.|samsungvd\.|samsungce\.)/.test(c)).slice(0, 8) })) };
    const d = (deviceId && (await devices()).find((x) => x.id === deviceId)) || await find(device);
    if (/dyson|temizleyic|nemlendir|aritic|arıtıc|purifier/i.test(String(device)) && !d) return await dyson(op, value);
    if (!d) return { error: `"${device}" adında bir cihaz bulamadım`, cihazlar: (await devices()).map((x) => x.ad) };
    const has = (c) => d.yetenek.includes(c);
    switch (op) {
      case "status": return await status(d);
      case "on": case "off": {
        if (!has("switch")) return { error: `${d.ad} aç/kapa desteklemiyor`, yetenekler: d.yetenek };
        const h = await st(`/devices/${d.id}/health`);
        const r = await send(d.id, "switch", op, [], d.swComp);
        const rs = r?.results?.[0]?.status || r?.error?.code || r?.status;
        log({ cihaz: d.ad, op, comp: d.swComp, saglik: h?.state, sonuc: rs, ham: JSON.stringify(r).slice(0, 200) });
        if (h?.state === "OFFLINE") return { error: `${d.ad} çevrimdışı görünüyor (eWeLink/SmartThings bağlantısı yok ya da cihazın fişi/Wi-Fi'ı kapalı). Komutu gönderdim ama ulaşmayabilir.` };
        if (rs !== "ACCEPTED" && rs !== "COMPLETED") return { error: `${d.ad} komutu kabul etmedi`, ayrinti: JSON.stringify(r).slice(0, 160) };
        for (let i = 0; i < 4; i++) {
          await new Promise((x) => setTimeout(x, 1500));
          const sv = (await st(`/devices/${d.id}/components/${d.swComp}/capabilities/switch/status`))?.switch?.value;
          if (sv === op) return { tamam: `${d.ad} ${op === "on" ? "açıldı" : "kapatıldı"}` };
          if (i === 3) { log({ cihaz: d.ad, dogrulama: sv }); return { error: `Komutu gönderdim ama ${d.ad} hâlâ "${sv === "on" ? "açık" : sv === "off" ? "kapalı" : sv}" görünüyor. Cihaz eWeLink'te çevrimdışı olabilir ya da SmartThings bağlantısı gecikiyor.` }; }
        }
      }
      case "temperature": {
        const cap = has("thermostatCoolingSetpoint") && (!has("thermostatHeatingSetpoint") || /klima|ac\b|air/i.test(d.ad + d.tip)) ? ["thermostatCoolingSetpoint", "setCoolingSetpoint"] : has("thermostatHeatingSetpoint") ? ["thermostatHeatingSetpoint", "setHeatingSetpoint"] : null;
        if (!cap) return { error: `${d.ad} sıcaklık ayarı desteklemiyor` };
        await send(d.id, cap[0], cap[1], [+value]); return { tamam: `${d.ad} ${value} dereceye ayarlandı` };
      }
      case "level": {
        if (has("airConditionerFanMode")) { const F = ["auto", "low", "medium", "high", "turbo"]; const f = isNaN(+value) ? String(value) : F[Math.max(0, Math.min(4, Math.round(+value / 2.5)))]; await send(d.id, "airConditionerFanMode", "setFanMode", [f]); return { tamam: `${d.ad} fanı ${f}` }; }
        if (has("fanSpeed")) { await send(d.id, "fanSpeed", "setFanSpeed", [Math.round(+value)]); return { tamam: `${d.ad} fan ${value}` }; }
        if (has("switchLevel")) { await send(d.id, "switchLevel", "setLevel", [Math.round(+value)]); return { tamam: `${d.ad} seviye %${value}` }; }
        return { error: `${d.ad} seviye ayarı desteklemiyor` };
      }
      case "mode": {
        if (has("airConditionerMode")) { const M = { soğutma: "cool", sogutma: "cool", serin: "cool", ısıtma: "heat", isitma: "heat", sıcak: "heat", otomatik: "auto", nem: "dry", kurutma: "dry", fan: "wind", vantilatör: "wind" }; const m = M[String(value).toLocaleLowerCase("tr")] || String(value); await send(d.id, "airConditionerMode", "setAirConditionerMode", [m]); return { tamam: `${d.ad} ${value} modunda` }; }
        if (has("airPurifierFanMode")) { await send(d.id, "airPurifierFanMode", "setAirPurifierFanMode", [String(value)]); return { tamam: `${d.ad} modu ${value}` }; }
        if (has("thermostatMode")) { await send(d.id, "thermostatMode", "setThermostatMode", [String(value)]); return { tamam: `${d.ad} modu ${value}` }; }
        return { error: `${d.ad} mod ayarı desteklemiyor` };
      }
      default: return { error: "Bilinmeyen işlem" };
    }
  } catch (e) { return { error: e.message === "no-login" ? "SmartThings girişi bu cihazda yok" : e.message }; }
}
