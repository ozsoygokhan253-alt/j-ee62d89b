// Akıllı ev: SmartThings'e bağlı tüm cihazlar (eWeLink soba, Matter ile eklenen Dyson, priz, lamba…), PC'siz.
import { st } from "./tv.js";
const norm = (t) => String(t || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
let cache = null, cacheAt = 0;
async function devices() {
  if (cache && Date.now() - cacheAt < 10 * 60000) return cache;
  const r = await st("/devices");
  cache = (r.items || []).map((d) => ({ id: d.deviceId, ad: d.label || d.name, tip: d.ocf?.deviceType || d.deviceTypeName || "",
    yetenek: [...new Set((d.components || []).flatMap((c) => c.capabilities.map((x) => x.id)))] }));
  cacheAt = Date.now();
  return cache;
}
async function find(name) {
  const l = await devices(), k = norm(name);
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
const send = (id, capability, command, args = []) => st(`/devices/${id}/commands`, { method: "POST", body: JSON.stringify({ commands: [{ component: "main", capability, command, arguments: args }] }) });
async function status(d) {
  const s = (await st(`/devices/${d.id}/status`))?.components?.main || {}, h = await st(`/devices/${d.id}/health`);
  const v = (cap, attr) => s[cap]?.[attr]?.value;
  return { ad: d.ad, cevrimici: h?.state !== "OFFLINE", acik: v("switch", "switch"), sicaklik: v("temperatureMeasurement", "temperature"),
    hedef_sicaklik: v("thermostatHeatingSetpoint", "heatingSetpoint"), fan: v("fanSpeed", "fanSpeed") ?? v("airConditionerFanMode", "fanMode"),
    hava_kalitesi: v("airQualitySensor", "airQuality") ?? v("dustSensor", "fineDustLevel"), pm25: v("fineDustSensor", "fineDustLevel"), nem: v("relativeHumidityMeasurement", "humidity"),
    guc_w: v("powerMeter", "power"), mod: v("airPurifierFanMode", "airPurifierFanMode") ?? v("thermostatMode", "thermostatMode") };
}
export async function homeControl({ op, device, value }) {
  try {
    if (["auto", "night", "humidify", "humidity", "oscillation"].includes(op)) return await dyson(op, value);
    if (op === "list") return { dyson: "Dyson hava temizleyici + nemlendirici (bilgisayar açıkken)", cihazlar: (await devices()).map((d) => ({ ad: d.ad, tur: d.tip, yapabildikleri: d.yetenek.filter((c) => !/^(healthCheck|refresh|ocf|execute|custom\.|samsungvd\.|samsungce\.)/.test(c)).slice(0, 8) })) };
    const d = await find(device);
    if (/dyson|temizleyic|nemlendir|aritic|arıtıc|purifier/i.test(String(device)) && !d) return await dyson(op, value);
    if (!d) return { error: `"${device}" adında bir cihaz bulamadım`, cihazlar: (await devices()).map((x) => x.ad) };
    const has = (c) => d.yetenek.includes(c);
    switch (op) {
      case "status": return await status(d);
      case "on": case "off": if (!has("switch")) return { error: `${d.ad} aç/kapa desteklemiyor` }; await send(d.id, "switch", op); return { tamam: `${d.ad} ${op === "on" ? "açıldı" : "kapatıldı"}` };
      case "temperature": if (!has("thermostatHeatingSetpoint")) return { error: `${d.ad} sıcaklık ayarı desteklemiyor` }; await send(d.id, "thermostatHeatingSetpoint", "setHeatingSetpoint", [+value]); return { tamam: `${d.ad} ${value} dereceye ayarlandı` };
      case "level": {
        if (has("fanSpeed")) { await send(d.id, "fanSpeed", "setFanSpeed", [Math.round(+value)]); return { tamam: `${d.ad} fan ${value}` }; }
        if (has("switchLevel")) { await send(d.id, "switchLevel", "setLevel", [Math.round(+value)]); return { tamam: `${d.ad} seviye %${value}` }; }
        return { error: `${d.ad} seviye ayarı desteklemiyor` };
      }
      case "mode": {
        if (has("airPurifierFanMode")) { await send(d.id, "airPurifierFanMode", "setAirPurifierFanMode", [String(value)]); return { tamam: `${d.ad} modu ${value}` }; }
        if (has("thermostatMode")) { await send(d.id, "thermostatMode", "setThermostatMode", [String(value)]); return { tamam: `${d.ad} modu ${value}` }; }
        return { error: `${d.ad} mod ayarı desteklemiyor` };
      }
      default: return { error: "Bilinmeyen işlem" };
    }
  } catch (e) { return { error: e.message === "no-login" ? "SmartThings girişi bu cihazda yok" : e.message }; }
}
