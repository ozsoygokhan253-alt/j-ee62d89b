// Bilgi ekranı: saat, tarih, hava (Open-Meteo, anahtarsız), hatırlatmalar.
import { reminders, settings } from "./store.js";

const $ = (id) => document.getElementById(id);
const WMO = { 0: "Açık", 1: "Az bulutlu", 2: "Parçalı bulutlu", 3: "Kapalı", 45: "Sisli", 48: "Kırağılı sis",
  51: "Hafif çisenti", 53: "Çisenti", 55: "Yoğun çisenti", 61: "Hafif yağmur", 63: "Yağmur", 65: "Kuvvetli yağmur",
  71: "Hafif kar", 73: "Kar", 75: "Yoğun kar", 77: "Kar taneleri", 80: "Sağanak", 81: "Kuvvetli sağanak",
  82: "Şiddetli sağanak", 85: "Kar sağanağı", 86: "Yoğun kar sağanağı", 95: "Gök gürültülü fırtına", 96: "Dolulu fırtına", 99: "Dolulu fırtına" };

export function tickClock() {
  const now = new Date();
  $("clock").textContent = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  $("date").textContent = now.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });
  const s = settings.get(), h = now.getHours();
  document.body.classList.toggle("night", !!s.nightDim && (h >= 23 || h < 7) && !document.body.dataset.awake);
}

let geo = null;
export async function refreshWeather() {
  const city = settings.get().city || "İstanbul";
  try {
    if (!geo || geo.city !== city) {
      const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`)).json();
      const r = g.results?.[0];
      if (!r) throw new Error("şehir bulunamadı");
      geo = { city, lat: r.latitude, lon: r.longitude, name: r.name };
    }
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`)).json();
    const c = w.current, d = w.daily;
    $("weather").querySelector(".body").innerHTML =
      `<div class="big">${Math.round(c.temperature_2m)}°</div>${WMO[c.weather_code] ?? ""} · ${geo.name}<br>` +
      `Hissedilen ${Math.round(c.apparent_temperature)}° · ${Math.round(d.temperature_2m_min[0])}°/${Math.round(d.temperature_2m_max[0])}° · Yağış %${d.precipitation_probability_max[0] ?? 0}`;
  } catch (e) {
    $("weather").querySelector(".body").textContent = "Hava alınamadı";
  }
}

export function renderReminders() {
  const list = reminders.all().slice(0, 4);
  $("reminders").querySelector(".body").innerHTML = list.length
    ? list.map((r) => `${new Date(r.at).toLocaleString("tr-TR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${escapeHtml(r.text)}`).join("<br>")
    : "Yok";
}

export function setSys(text) { $("sys").querySelector(".body").innerHTML = text; }

function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
