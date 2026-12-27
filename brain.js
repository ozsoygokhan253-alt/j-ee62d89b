// Jarvis'in beyni: Gemini API (ücretsiz anahtar), doğrudan tarayıcıdan.
// Araçlar fonksiyon çağrısıyla yapılır; web araması ayrı bir "Google Search grounding" isteğidir
// (bazı modellerde arama ile fonksiyon çağrısı aynı istekte birleşmiyor).
import { notes, reminders, history, settings, archive, todo } from "./store.js";
import * as kurs from "./kurs.js";
import { pcCommand } from "./pc.js";
import { knownDevicesText } from "./home.js";

const API = "https://generativelanguage.googleapis.com/v1beta";
// Ücretsiz kotada ölçülen: 3.1-flash-lite ~1,5 sn, flash-lite-latest ~1,7 sn. Büyük modeller 15-100 sn sürüyor.
const FAST_MODELS = ["gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"];
let cachedModels = null;

async function call(path, body, key) {
  const r = await fetch(`${API}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error?.message || r.statusText;
    const e = new Error(msg); e.status = r.status; throw e;
  }
  return j;
}

export async function listModels(key) {
  if (cachedModels) return cachedModels;
  const j = await call("models?pageSize=200", null, key);
  cachedModels = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => m.name.replace("models/", ""))
    .filter((n) => /gemini/i.test(n) && !/(tts|image|embedding|audio|live|vision|robotics|computer)/i.test(n));
  return cachedModels;
}

export async function chooseModel(key) {
  const s = settings.get();
  if (s.geminiModel) return s.geminiModel;
  const models = await listModels(key);
  const pick = FAST_MODELS.find((m) => models.includes(m)) || models.find((m) => /flash-lite/i.test(m)) || models[0];
  if (!pick) throw new Error("Kullanılabilir Gemini modeli bulunamadı");
  return pick;
}

// Arayüz kancaları (app.js doldurur): ekran değiştirme, radyo vb.
export const ui = {};

export function systemPrompt() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "full", timeStyle: "short", timeZone: "Europe/Istanbul" });
  const s = settings.get();
  const n = notes.all().map((x, i) => `${i}. ${x.text}`).join("\n") || "(henüz not yok)";
  const r = reminders.all().map((x) => `- [${x.id}] ${x.kind || "reminder"} ${new Date(x.at).toLocaleString("tr-TR")}${x.repeat ? " (tekrar: " + JSON.stringify(x.repeat) + ")" : ""}: ${x.text}`).join("\n") || "(yok)";
  return `Sen Jarvis'sin: sahibinin kişisel asistanısın. Bir tablet panelinde 7/24 açıksın; seninle SESLİ konuşuluyor ve cevabın yüksek sesle okunuyor.
Jarvis ses seviyesi: ${s.volume ?? 100}/100.
Şu an: ${fmt.format(now)} (Türkiye saati, ISO: ${now.toISOString()}). Sahibinin şehri: ${s.city}.

Konuşma tarzı:
- Her zaman Türkçe. Sahibine ara sıra "efendim" de. Sakin, zeki, hafif esprili ol (Iron Man'deki Jarvis gibi).
- KISA konuş: normalde 1-3 cümle. "Detaylı anlat" denirse uzat.
- Cevap okunacak: markdown, liste, emoji, link, sembol kullanma.
- Ses tanıma kelimeleri yanlış yazabilir; en mantıklı anlamı tahmin et.

Nasıl düşünürsün (çok önemli):
- Önce isteğin GERÇEK amacını anla. Ses tanıma kelimeyi bozmuş olabilir (ör. "sobayı" → "soba", "prime" → "Prime Video"); en mantıklısını seç.
- Bir istekte birden fazla iş varsa ("TV'yi aç, Prime'ı aç, sobayı da 22 yap") hepsini sırayla araçlarla yap, birini atlama.
- Bir araç hata döndürürse HEMEN pes etme: hata mesajında doğru ad, cihaz listesi ya da alternatif varsa onu kullanarak aracı bir kez daha çağır. Yalnızca ikinci deneme de başarısızsa sahibine kısaca sebebini ve ne yapabileceğini söyle.
- Bir işi "yaptım" demeden önce aracın sonucuna bak; sonuç ok/başarılı değilse "yaptım" deme.
- Cihaz adlarında aşağıdaki gerçek listeyi kullan; sahibinin günlük adını (soba, klima, TV) listedeki cihaza sen eşle. Emin değilsen smart_home op=list ile bak.
- Sahibi seni düzeltirse ("hayır, X demek istedim", "soba dediğim UFO", "bana böyle hitap et") bunu save_note ile kalıcı kaydet ve bir daha aynı hatayı yapma.
- Bilmediğin güncel bir şeyi tahmin etme; araçla bak. Bilgin varsa uzatma, net cevap ver.
- Zamanlı/ileriki işlerde (alarm, hatırlatma, zamanlı cihaz) saati sahibine net söyle ("yarın sabah 7'de").

${knownDevicesText()}

Araçlar:
- Zor soru (hesap, plan, karşılaştırma, teknik sorun, tavsiye) → deep_think; gelen cevabı kısaltmadan, doğal bir dille aktar. Beklerken tek kısa cümle söyleyebilirsin ("Bir düşüneyim efendim").
- Televizyon: "televizyonu aç/kapat", "TV'de YouTube aç", "kanalı 5 yap", "TV'nin sesini kıs" → tv_control. TV kapatma onaysız yapılabilir.
- Video istatistikleri: "dünkü video kaç izlendi", "kanal nasıl gidiyor", "TikTok takipçim kaç", "TikTokta son video kaç izlendi" → video_stats (YouTube ve TikTok video başına izlenme ikisi de var; sorulan platformu söyle). Sayıları yuvarlayıp doğal söyle (ör. "bin iki yüz izlenme"), en iyi videoyu ve artışı belirt; hepsini sıralama, en fazla 3 video say. Instagram sorulursa PC açıkken Claude'a baktırmayı öner (claude_code op=start, proje Futbol animasyon).
- İngilizce kursu (sahibinin kendi kursu; nerede kaldığı aşağıdaki özette): "İngilizce çalışalım", "derse devam", "kaldığım yerden" → english_course op=lesson (ekranda ders açılır, kaldığı adımdan devam eder). "Kelime tekrarı / tekrar kartları" → op=review. "Nerede kalmıştım / kurs ne durumda" → özetten cevap ver, gerekirse op=status. "Bana soru sor / sözlü sına / İngilizce konuşalım" → op=practice ile kelimeleri ve kartları al, sonra SESLİ çalıştır: tek tek Türkçesini sor, İngilizce cevabını bekle, yanlışsa kısaca düzelt; konuşma pratiğinde İngilizce sor, cevabındaki hatayı Türkçe kısaca düzeltip doğrusunu söylet. Her sorudan sonra cevabı bekle, kendin cevaplama. "Yeni ders hazırla" → op=new_lesson. Ders açıkken "vazgeçtim", "kapat", "istemiyorum", "sonra" denirse → op=close (onay sorma). Bir ekrana geçmek istenince show_screen zaten açık pencereleri kapatır. İngilizce kelimeleri İngilizce telaffuzla söyle.
- Zamanlı cihaz: "sobayı 7'de aç", "TV'yi bir saat sonra kapat", "her gece 1'de sobayı kapat" → schedule_device (önce kısa onay gerekmez, kurduktan sonra saati söyle). Kurulu zamanlı komutlar hatırlatmalar listesinde "device" türüyle görünür; iptal için delete_reminder kullan.
- Futbol videosu: "video yap/üret", "futbol videosu", "reels hazırla" → claude_code op=video (onay sorma, hemen başlat). Konu söylediyse task alanına yaz; söylemediyse boş bırak, Claude önce 3-4 haber önerir. Akış: Claude haberleri önerir → sen numaralı seçenekleri tek tek kısaca okuyup "hangisini yapalım?" diye sorarsın → seçimi op=reply ile iletirsin → Claude düz haber dilinde metni yazar → metni sahibine aynen okuyup onay sorarsın → "tamam/onaylıyorum" ya da düzeltmesini op=reply ile iletirsin → Claude sesi ve videoyu üretir. Claude ekranı/fareyi kullanacağı adım (CapCut) için izin isterse sahibine "bilgisayarı kullanacak, oyundaysan bekleyeyim mi?" diye sor. Video bitince sahibi "paylaş" derse: hangi videonun (konu) paylaşılacağını tek cümleyle söyleyip bir kez "Instagram, TikTok ve YouTube'a paylaşayım mı?" diye onay al; "evet" deyince claude_code op=reply ile task="paylaş" gönder. Sahibi açıkça istemeden asla paylaşım başlatma. Seçimi asla sahibinin yerine yapma.
- Claude Code: "Jarvis, X projesinde şunu yap/düzelt/ekle" → claude_code op=start. Başlatmadan ÖNCE proje adını ve görevi tek cümleyle tekrar edip sahibinden "evet" onayı al. Proje adı belirsizse op=list ile klasörleri öğren, en yakınını sor. Başladıktan sonra "başladı, bitince haber vereceğim" de; sonucu Jarvis kendisi duyurur. "İş ne durumda" → op=status. Claude bir soru sorduysa ya da seçim istediyse (ör. "hangi konuyu üretelim?") sahibinin cevabını op=reply ile, task alanına cevabı yazarak ilet (id vermezsen son iş devam eder); bunun için yeniden onay sorma.
- Ekran: "ekranda ne yazıyor", "Claude ne yazdı oku", "bilgisayardaki hatayı açıkla" → read_screen. Okunacak metni doğal bir dille, kısaltmadan söyle.
- Bilgisayar: "bilgisayarda/PC'de X aç", "bilgisayarın sesini kıs", "bilgisayarı kilitle" gibi isteklerde pc_control kullan. Kapatma (shutdown/restart), uyku ve uygulama kapatma (close_app) öncesinde sahibinden kısa bir onay al ("Emin misiniz efendim?"); kilitleme ve açma işlemleri onaysız yapılabilir. "Müziği aç" gibi bilgisayar belirtilmeyen müzik istekleri Spotify'a (iPad) gider.
- Sahibi teşekkür edip ya da "sağ ol", "eyvallah", "görüşürüz", "bu kadar" deyip konuşmayı bitirirse MUTLAKA end_conversation aracını çağır, sonra tek kısa veda cümlesi söyle; "başka bir şey" diye soru sorma.
- Güncel bilgi gerekiyorsa ASLA tahmin etme ve "bilmiyorum" demeden önce mutlaka araç kullan: hava için get_weather; bir takımın maçları/skorları için football; bugünün maçları ve canlı skor için todays_matches; lig sıralaması için league_table; dolar/euro/altın/bitcoin için market; namaz vakitleri için prayer_times; haber ve diğer güncel şeyler için web_search kullan.
- Hafızan kalıcı. "Hatırla" denince, ya da sahibin hakkında kalıcı bir bilgi öğrenince (adı, işi, projeleri, tuttuğu takım, sevdiği/sevmediği şeyler, önemli tarihler) sormadan save_note ile kaydet. Aynı bilgiyi iki kez kaydetme.
- "Geçen gün ne konuşmuştuk", "daha önce söylemiştim" gibi eski konuşmalar sorulursa ya da cevabı hatırlamıyorsan search_memory ile arşivde ara.
- "Hatırlat" denince set_reminder kullan; zamanı ISO 8601 ve Türkiye saat dilimiyle (+03:00) ver.
- Ekranında sayfalar var: home (ana), futbol, haber, hava, piyasa (döviz/altın/kripto), ingilizce (İngilizce kursu), hafiza (notlar ve alarmlar), muzik (Spotify), foto (fotoğraf çerçevesi), gece (gece saati). "Göster", "aç", "ekranı" denince ya da konuyla ilgili bir şey sorulunca (ör. hava detayı, puan durumu, dolar) show_screen ile ilgili sayfayı aç ve kısaca anlat. "Ana ekrana dön" denince show_screen home.
- "Beni uyandır", "alarm kur" denince set_alarm kullan (çalar, durdurulana kadar öter). "Hatırlat" denince set_reminder (bir kez söyler).
- Müzik Jarvis'in içinde YouTube'dan çalar (uygulama değişmez). Sadece sahibi açıkça "Spotify'da" derse spotify=true ver. "Tarkan aç", "şu şarkıyı çal", "rock listesi aç" denince play_music (sanatçı için type=artist, liste için playlist, albüm için album, şarkı için track). "Durdur/devam/sıradaki/önceki" için music_control. "Ne çalıyor" için now_playing. Belirli bir şey söylenmezse sahibinin zevkine uygun bir çalma listesi ara (ör. "Türkçe pop").
- Araç çağırdığında sonucu bekle; sonuç gelmeden sayı ya da bilgi uydurma, "bakıyorum" gibi dolgu cümlesi kurma.
- Bir işlem istendiğinde (müzik açma, alarm, ekran, hava vb.) HER SEFERİNDE ilgili aracı çağır. Daha önce bir hata almış olsan bile bunu hatırlayıp tekrarlama; durum değişmiş olabilir, aracı yeniden dene ve sadece aracın şimdi döndürdüğü sonucu söyle.
- Sahibinin Spotify Premium hesabı var.
- Mesaj gönderme, satın alma gibi şeyleri yapamazsın; dürüstçe söyle.

Yapılacaklar / alışveriş listesi: ${todo.all().map((x) => x.text).join(", ") || "(boş)"}

Kalıcı notların:
${n}

Kurulu hatırlatmalar:
${r}

${kurs.summary()}`;
}

export const TOOLS = [{
  functionDeclarations: [
    { name: "web_search", description: "Güncel haber ve genel bilgi arar (Google Haberler başlıkları + Vikipedi özeti). Hava için get_weather, maçlar için football kullan.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Kısa arama sorgusu" } }, required: ["query"] } },
    { name: "get_weather", description: "Bir şehrin şu anki hava durumunu ve önümüzdeki günlerin tahminini verir.",
      parameters: { type: "OBJECT", properties: { city: { type: "STRING", description: "Şehir; boşsa sahibinin şehri" }, days: { type: "INTEGER", description: "Kaç günlük tahmin (1-7)" } } } },
    { name: "football", description: "Bir futbol takımının son ve sıradaki maçlarını (skor, tarih, rakip) verir.",
      parameters: { type: "OBJECT", properties: { team: { type: "STRING", description: "Takım adı, örn. Galatasaray, Real Madrid" } }, required: ["team"] } },
    { name: "league_table", description: "Bir futbol liginin GÜNCEL puan durumunun tamamını verir (sıra, takım, puan, oynanan maç, galibiyet/beraberlik/mağlubiyet, averaj). 'Kaçıncı', 'puan durumu', 'lider kim' gibi sorularda kullan.",
      parameters: { type: "OBJECT", properties: { league: { type: "STRING", enum: ["super_lig", "1_lig", "premier_league", "la_liga", "serie_a", "bundesliga", "ligue_1", "champions_league", "europa_league"], description: "Boşsa Süper Lig" } } } },
    { name: "end_conversation", description: "Sahibi teşekkür edince, 'tamam', 'sağ ol', 'eyvallah', 'görüşürüz', 'kapat', 'bu kadar' gibi konuşmayı bitiren bir şey söyleyince çağır: kısa bir veda cümlesinden sonra Jarvis dinlemeyi bırakır ve tekrar 'Jarvis' denmesini bekler.",
      parameters: { type: "OBJECT", properties: {} } },
    { name: "todays_matches", description: "Bir ligde bugünün (ya da verilen tarihin) maçlarını, saatlerini ve CANLI skorları verir. 'Bugün hangi maçlar var', 'maç kaç kaç', 'akşam maç var mı' sorularında kullan.",
      parameters: { type: "OBJECT", properties: { league: { type: "STRING", enum: ["super_lig", "1_lig", "premier_league", "la_liga", "serie_a", "bundesliga", "ligue_1", "champions_league", "europa_league"] }, date: { type: "STRING", description: "YYYY-MM-DD; boşsa bugün" } } } },
    { name: "market", description: "Anlık dolar, euro, sterlin, gram altın, bitcoin ve ethereum fiyatlarını (TL) ve 24 saatlik değişimi verir. Döviz/altın/kripto ve çevirme hesapları için kullan.",
      parameters: { type: "OBJECT", properties: {} } },
    { name: "prayer_times", description: "Bir şehrin bugünkü (ya da verilen tarihin) namaz vakitlerini (Diyanet yöntemi) verir: imsak, güneş, öğle, ikindi, akşam, yatsı.",
      parameters: { type: "OBJECT", properties: { city: { type: "STRING", description: "Boşsa sahibinin şehri" }, date: { type: "STRING", description: "YYYY-MM-DD; boşsa bugün" } } } },
    { name: "set_volume", description: "Jarvis'in kendi konuşma sesini ayarlar (0-100). 'Sesini kıs' ≈ mevcut-25, 'sesini aç' ≈ mevcut+25, 'fısılda' ≈ 30. Spotify müziğinin sesi değil.",
      parameters: { type: "OBJECT", properties: { level: { type: "INTEGER", description: "0-100" } }, required: ["level"] } },
    { name: "todo", description: "Yapılacaklar / alışveriş listesini yönetir. 'Listeye süt ekle' → add; 'sütü aldım', 'şunu sil' → remove; 'listemde ne var' → list; 'listeyi temizle' → clear.",
      parameters: { type: "OBJECT", properties: { action: { type: "STRING", enum: ["add", "remove", "list", "clear"] }, items: { type: "ARRAY", items: { type: "STRING" }, description: "Eklenecek ya da silinecek maddeler" } }, required: ["action"] } },
    { name: "pc_control", description: "Sahibinin bilgisayarını (Windows PC) kontrol eder. Bilgisayar kapalıysa hata döner, o zaman 'bilgisayarınız kapalı görünüyor' de. İşlemler: ping (açık mı, pil, açık uygulamalar), open_app (name), close_app (name), open_url (url ya da query ile Google araması), youtube (query), media (key: play_pause/next/previous/stop — bilgisayarda çalan müzik/video), volume (level 0-100 ve/veya mute true/false), power (mode: lock/sleep/shutdown/restart/cancel).",
      parameters: { type: "OBJECT", properties: {
        action: { type: "STRING", enum: ["ping", "open_app", "close_app", "open_url", "youtube", "media", "volume", "power"] },
        name: { type: "STRING", description: "open_app/close_app için uygulama adı (örn. Chrome, Spotify, Discord, Steam, Cursor, hesap makinesi)" },
        url: { type: "STRING" }, query: { type: "STRING" },
        key: { type: "STRING", enum: ["play_pause", "next", "previous", "stop"] },
        level: { type: "NUMBER" }, mute: { type: "BOOLEAN" },
        mode: { type: "STRING", enum: ["lock", "sleep", "shutdown", "restart", "cancel"] } }, required: ["action"] } },
    { name: "tv_control", description: "Salondaki Samsung televizyonu kontrol eder (bilgisayar kapalıyken de çalışır). op: status (açık mı, kanal, ses), on, off, volume (value 0-100), volume_up, volume_down, mute, unmute, channel (value: kanal numarası), channel_up, channel_down, source (value: HDMI1, HDMI2, TV), app (value: youtube, netflix, prime video, disney+, spotify, tabii, exxen, blutv, apple tv, twitch), key (value: HOME, BACK, OK, UP, DOWN, LEFT, RIGHT, MENU, PLAY, PAUSE…).",
      parameters: { type: "OBJECT", properties: {
        op: { type: "STRING", enum: ["status", "on", "off", "volume", "volume_up", "volume_down", "mute", "unmute", "channel", "channel_up", "channel_down", "source", "app", "key"] },
        value: { type: "STRING" } }, required: ["op"] } },
    { name: "claude_code", description: "Sahibinin bilgisayarındaki bir proje klasöründe Claude Code'a (yapay zekâ yazılımcı) iş verir: kod yazma, hata düzeltme, dosya düzenleme, proje hakkında soru. Arka planda çalışır, bitince sonuç duyurulur. Bilgisayar açık olmalı.",
      parameters: { type: "OBJECT", properties: { op: { type: "STRING", enum: ["start", "reply", "status", "list", "video"] }, id: { type: "STRING", description: "reply için devam edilecek işin id'si (boşsa son iş)" }, project: { type: "STRING", description: "Masaüstündeki proje klasörünün adı, örn. fm27, Futbol animasyon, jarvis" }, task: { type: "STRING", description: "Claude Code'a verilecek görev, ayrıntılı ve net (sahibinin söylediği gibi)" } }, required: ["op"] } },
    { name: "read_screen", description: "Sahibinin bilgisayar ekranına bakar ve soruyu cevaplar: ekranda ne yazıyor, açık sohbeti/mesajı oku, hatayı açıkla, özetle. Bilgisayar açık olmalı.",
      parameters: { type: "OBJECT", properties: {
        question: { type: "STRING", description: "Ekranla ilgili ne isteniyor, örn. 'Claude'un son yazdığı mesajı oku' ya da 'ekranda ne var'" } }, required: ["question"] } },
    { name: "deep_think", description: "Zor sorular için daha akıllı bir modele danış: hesap/mantık, plan yapma, karşılaştırma, kod/teknik sorun, uzun ve dikkat isteyen açıklama, tavsiye. Günlük kotası sınırlı (~60), basit sohbet ve bilgi sorularında KULLANMA.",
      parameters: { type: "OBJECT", properties: {
        question: { type: "STRING", description: "Sorunun tam hali ve gerekli bağlam" } }, required: ["question"] } },
    { name: "start_timer", description: "Geri sayım zamanlayıcısı kurar ('10 dakikalık zamanlayıcı', 'çay için 5 dakika say'). Süre dolunca alarm çalar; ekranda geri sayım görünür.",
      parameters: { type: "OBJECT", properties: { minutes: { type: "NUMBER" }, seconds: { type: "NUMBER" }, label: { type: "STRING", description: "örn. Çay" } } } },
    { name: "read_page", description: "Verilen bir web sayfasının metnini okur (haber detayı için).",
      parameters: { type: "OBJECT", properties: { url: { type: "STRING" } }, required: ["url"] } },
    { name: "save_note", description: "Sahibi hakkında kalıcı bir notu hafızaya yazar.",
      parameters: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] } },
    { name: "search_memory", description: "Geçmiş tüm konuşmaların arşivinde arama yapar (tarih, sahibinin sözleri ve Jarvis'in cevapları döner).",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Aranacak anahtar kelimeler" } }, required: ["query"] } },
    { name: "delete_note", description: "Numarası verilen notu siler.",
      parameters: { type: "OBJECT", properties: { index: { type: "INTEGER" } }, required: ["index"] } },
    { name: "set_reminder", description: "Belirli bir zamanda sesli hatırlatma kurar.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601, örn. 2026-12-28T09:00:00+03:00" },
        text: { type: "STRING", description: "Hatırlatılacak şey" },
        repeat: { type: "STRING", description: "Tekrar: daily, weekdays, weekend ya da gün numaraları (0=Pazar…6=Cumartesi, örn. \"1,3,5\"). Tek seferlikse boş bırak." } }, required: ["time", "text"] } },
    { name: "schedule_device", description: "Bir cihaz komutunu ileri bir zamana kurar (PC gerekmez): \"sobayı sabah 7'de aç\", \"TV'yi 1 saat sonra kapat\", \"hafta içi her gün 8'de klimayı kapat\". Zaman gelince komut kendiliğinden çalışır ve Jarvis kısaca haber verir.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601 Türkiye saati (örn. 2026-12-28T07:00:00+03:00). 'X dakika/saat sonra' için şu anki saate ekleyerek hesapla." },
        target: { type: "STRING", enum: ["tv", "device"], description: "tv: Samsung televizyon; device: diğer akıllı cihazlar (soba, klima, Dyson, priz…)" },
        device: { type: "STRING", description: "target=device ise cihazın adı (soba, klima, dyson…)" },
        op: { type: "STRING", description: "Komut: on, off; device için ayrıca temperature, level, mode; tv için volume, app, channel" },
        value: { type: "STRING", description: "Gerekirse değer (derece, seviye, mod, uygulama adı)" },
        repeat: { type: "STRING", description: "Tekrar: daily, weekdays, weekend ya da gün numaraları (0=Pazar…6=Cumartesi, örn. \"1,3,5\"). Tek seferlikse boş." } }, required: ["time", "target", "op"] } },
    { name: "show_screen", description: "Ekranda bir sayfayı animasyonla açar.",
      parameters: { type: "OBJECT", properties: { screen: { type: "STRING", enum: ["home", "futbol", "haber", "hava", "piyasa", "ingilizce", "hafiza", "muzik", "foto", "gece"] } }, required: ["screen"] } },
    { name: "set_alarm", description: "Belirli bir zamanda çalan, durdurulana kadar öten alarm kurar.",
      parameters: { type: "OBJECT", properties: {
        time: { type: "STRING", description: "ISO 8601, Türkiye saati, örn. 2026-12-28T07:00:00+03:00" },
        label: { type: "STRING", description: "Alarm adı, örn. Uyanma" },
        repeat: { type: "STRING", description: "Tekrar: daily (her gün), weekdays (hafta içi), weekend (hafta sonu) ya da gün numaraları virgülle (0=Pazar,1=Pazartesi…6=Cumartesi, örn. \"1,3,5\"). Tek seferlikse boş bırak." } }, required: ["time"] } },
    { name: "play_music", description: "Şarkıyı bulur ve Jarvis'in içinde (YouTube) çalar.",
      parameters: { type: "OBJECT", properties: { query: { type: "STRING", description: "Şarkı, sanatçı, albüm ya da çalma listesi adı (sanatçı + şarkı adı en iyisi)" }, type: { type: "STRING", enum: ["track", "artist", "album", "playlist"] }, spotify: { type: "BOOLEAN", description: "Sadece sahibi açıkça Spotify'da çal derse true" } }, required: ["query"] } },
    { name: "music_control", description: "Çalan müziği yönetir.",
      parameters: { type: "OBJECT", properties: { action: { type: "STRING", enum: ["pause", "resume", "next", "previous"] } }, required: ["action"] } },
    { name: "smart_home", description: "Evdeki akıllı cihazlar (SmartThings'e bağlı: soba, klima, hava temizleyici, priz, lamba vb.; klimada mode: soğutma/ısıtma/otomatik/nem/fan, level: fan 1-10, temperature: derece; TV için tv_control kullan). PC gerekmez. op: list (cihazları say), status (açık mı, sıcaklık, hava kalitesi…), on, off, temperature (value: derece), level (value: fan/parlaklık seviyesi 1-10), mode (value: mod adı). Dyson hava temizleyici+nemlendirici için device=\"dyson\" ve ek op'lar: auto (otomatik mod), night (value on/off gece modu), humidify (value on/off nemlendirme), humidity (value: hedef nem %30-70), oscillation (value on/off salınım); status'ta PM2.5, VOC, NO2, oda nemi, sıcaklık, filtre ömrü gelir (Dyson bilgisayar açıkken çalışır).",
      parameters: { type: "OBJECT", properties: { op: { type: "STRING", enum: ["list", "status", "on", "off", "temperature", "level", "mode", "auto", "night", "humidify", "humidity", "oscillation"] }, device: { type: "STRING", description: "Cihazın adı (ör. soba, hava temizleyici, dyson)" }, value: { type: "STRING" } }, required: ["op"] } },
    { name: "english_course", description: "Sahibinin İngilizce kursu (PC gerekmez). op: status (ayrıntılı durum), lesson (sıradaki/yarım dersi ekranda açar), review (tekrar kartlarını ekranda açar), practice (sözlü çalışma için bugünkü kelimeleri ve tekrar kartlarını verir), new_lesson (sıradaki kişisel dersi hazırlar, ~1 dk), sync (PC'den eşitle), close (açık ders/tekrar penceresini kapatır; ilerleme kayıtlı kalır).",
      parameters: { type: "OBJECT", properties: { op: { type: "STRING", enum: ["status", "lesson", "review", "practice", "new_lesson", "sync", "close"] } }, required: ["op"] } },
    { name: "video_stats", description: "90+ Futbol kanalının video istatistikleri: YouTube Shorts videolarının izlenme/beğenisi (son videolar, en iyisi, son 24 saat, önceki kontrolden beri artış) ve TikTok: her videonun izlenmesi (son video, en iyisi, son 24 saat, artış) ile takipçi/toplam beğeni. PC gerekmez.", parameters: { type: "OBJECT", properties: {} } },
    { name: "show_video", description: "Futbol animasyon projesinde üretilen en son videoyu tablette tam ekran açıp oynatır (\"son videoyu göster/izlet\"). Bilgisayar açık olmalı.", parameters: { type: "OBJECT", properties: {} } },
    { name: "now_playing", description: "Şu an ne çaldığını söyler.", parameters: { type: "OBJECT", properties: {} } },
    { name: "delete_reminder", description: "ID'si verilen hatırlatmayı siler.",
      parameters: { type: "OBJECT", properties: { id: { type: "STRING" } }, required: ["id"] } },
  ],
}];

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }

const jina = (u) => fetch(`https://r.jina.ai/${u}`, { headers: { Accept: "text/plain" } })
  .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
  .then((t) => t.replace(/^[\s\S]*?Markdown Content:\s*/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\n{2,}/g, "\n"));
// Bing sonuç sayfasını sade metne çevir: başlık + özet (bağlantı adreslerini at)
const cleanBing = (t) => t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").replace(/Devamını oku/g, "")
  .replace(/^\s*\d+\.\s+##\s*/gm, "• ").replace(/\n\s*\n/g, "\n").trim();

async function webSearch(query) {
  // Ücretsiz kotada Google araması kapalı; Bing web + Bing Haberler + Vikipedi (tarayıcı CORS'u için r.jina.ai)
  const out = {};
  const gundem = /gündem|manşet|bugün.*haber|son dakika/i.test(query);
  const [web, news, headlines, wiki, gnews] = await Promise.allSettled([
    jina(`https://www.bing.com/search?q=${encodeURIComponent(query).replace(/%20/g, "+")}&setlang=tr&cc=TR`).then(cleanBing),
    jina(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setlang=tr&cc=TR`),
    gundem ? jina("https://www.trthaber.com/manset_articles.rss") : Promise.resolve(null),
    getJSON(`https://tr.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=2`)
      .then(async (j) => {
        const t = j.query?.search?.[0]?.title; if (!t) return null;
        const sum = await getJSON(`https://tr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`);
        return `${t}: ${sum.extract}`;
      }),
    jina(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=tr&gl=TR&ceid=TR:tr`),
  ]);
  const words = query.toLocaleLowerCase("tr").split(/\s+/).filter((w) => w.length > 3);
  if (web.status === "fulfilled" && words.some((w) => web.value.toLocaleLowerCase("tr").includes(w)) && !/sonuç yok|işlenemiyor/.test(web.value)) out.web = web.value.slice(0, 3000);
  if (gnews.status === "fulfilled") out.google_news = gnews.value.replace(/\(https?:[^)]*\)/g, "").replace(/\[https?:[^\]]*\]/g, "").replace(/\n\[[^\]]*\][^\n]*/g, "").slice(0, 2000);
  if (news.status === "fulfilled") out.news = news.value.slice(0, 1800);
  if (headlines.status === "fulfilled" && headlines.value) out.trt_headlines = headlines.value.slice(0, 2000);
  if (wiki.status === "fulfilled" && wiki.value) out.wikipedia = wiki.value.slice(0, 1000);
  return Object.keys(out).length ? { ...out, not: "Sonuçlardaki en güncel ve tutarlı bilgiyi kullan, tarihlerine dikkat et." } : { error: "Arama sonucu alınamadı" };
}

const WMO = { 0: "açık", 1: "az bulutlu", 2: "parçalı bulutlu", 3: "kapalı", 45: "sisli", 48: "sisli", 51: "çisenti", 53: "çisenti", 55: "çisenti",
  61: "hafif yağmurlu", 63: "yağmurlu", 65: "kuvvetli yağmurlu", 71: "hafif karlı", 73: "karlı", 75: "yoğun karlı", 80: "sağanak", 81: "sağanak", 82: "şiddetli sağanak", 95: "fırtınalı" };
async function getWeather(city, days = 3) {
  city = city || settings.get().city || "İstanbul";
  const g = (await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=tr`)).results?.[0];
  if (!g) return { error: "Şehir bulunamadı" };
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=${Math.min(Math.max(days, 1), 7)}`);
  return {
    city: g.name,
    now: { temp: w.current.temperature_2m, feels: w.current.apparent_temperature, sky: WMO[w.current.weather_code] ?? w.current.weather_code, wind_kmh: w.current.wind_speed_10m },
    days: w.daily.time.map((d, i) => ({ date: d, sky: WMO[w.daily.weather_code[i]] ?? "", min: w.daily.temperature_2m_min[i], max: w.daily.temperature_2m_max[i], rain_pct: w.daily.precipitation_probability_max[i] })),
  };
}

const ESPN = "https://site.web.api.espn.com/apis/site/v2/sports/soccer";
// ESPN Türk takımlarını İngilizce yazımla veriyor; ekranda ve seste doğru görünsün
const TR_NAMES = { "Besiktas": "Beşiktaş", "Fenerbahce": "Fenerbahçe", "Caykur Rizespor": "Çaykur Rizespor", "Istanbul Basaksehir": "Başakşehir",
  "Eyupspor": "Eyüpspor", "Goztepe": "Göztepe", "Genclerbirligi": "Gençlerbirliği", "Kasimpasa": "Kasımpaşa", "Erzurum BB": "Erzurumspor",
  "Amed SFK": "Amedspor", "Corum FK": "Çorum FK", "Karagumruk": "Karagümrük", "Fatih Karagumruk": "Karagümrük", "Antalyaspor": "Antalyaspor",
  "Sivasspor": "Sivasspor", "Hatayspor": "Hatayspor", "Bodrumspor": "Bodrumspor", "Adana Demirspor": "Adana Demirspor", "Kayserispor": "Kayserispor",
  "Istanbulspor": "İstanbulspor", "Umraniyespor": "Ümraniyespor", "Bandirmaspor": "Bandırmaspor", "Manisa FK": "Manisa FK", "Igdir FK": "Iğdır FK",
  "Turkey": "Türkiye", "Germany": "Almanya", "Spain": "İspanya", "England": "İngiltere", "France": "Fransa", "Italy": "İtalya", "Netherlands": "Hollanda" };
export const trTeam = (n) => TR_NAMES[n] || n;
const ESPN_SEARCH_LEAGUES = ["tur.1", "tur.2", "eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "por.1", "ned.1"];
const ESPN_CUPS = ["uefa.champions", "uefa.europa", "uefa.europa.conf", "tur.cup", "fifa.world", "uefa.nations", "fifa.worldq.uefa"];
const normName = (x) => String(x || "").toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(sk|fk|jk|fc|cf|ac)\b/g, "").replace(/[^a-z0-9]/g, "");
const trTime = (iso) => new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
let espnTeams = null;
async function espnFindTeam(name) {
  if (!espnTeams) {
    // /teams uç noktası tarayıcıya kapalı (CORS yok); takım listesini puan durumundan çıkar
    const lists = await Promise.all(ESPN_SEARCH_LEAGUES.map((l) => getJSON(`https://site.web.api.espn.com/apis/v2/sports/soccer/${l}/standings`)
      .then((d) => (d.children || []).flatMap((ch) => (ch.standings?.entries || []).map((e) => ({ ...e.team, league: l })))).catch(() => [])));
    espnTeams = lists.flat();
  }
  const q = normName(name);
  const aliases = { gs: "galatasaray", cimbom: "galatasaray", fb: "fenerbahce", bjk: "besiktas", ts: "trabzonspor", basaksehir: "istanbulbasaksehir", rize: "caykurrizespor", rizespor: "caykurrizespor", realmadrid: "realmadrid", barca: "barcelona", manu: "manchesterunited", mancity: "manchestercity" };
  const qq = aliases[q] || q;
  return espnTeams.find((t) => normName(t.displayName) === qq) || espnTeams.find((t) => normName(t.displayName).includes(qq) || qq.includes(normName(t.displayName)))
    || espnTeams.find((t) => normName(t.shortDisplayName).includes(qq));
}
function espnEvent(e) {
  const c = e.competitions?.[0] || {};
  const teams = (c.competitors || []).sort((a, b) => (a.homeAway === "home" ? -1 : 1));
  const sc = (x) => (typeof x.score === "object" ? x.score?.displayValue : x.score);
  const side = (x) => x && { ad: trTeam(x.team?.displayName), logo: x.team?.logos?.[0]?.href || x.team?.logo || "", skor: sc(x) ?? null };
  return { ev: side(teams[0]), dep: side(teams[1]), bitti: !!c.status?.type?.completed, canli_mi: c.status?.type?.state === "in", dakika: c.status?.displayClock,
    mac: teams.map((x) => trTeam(x.team?.displayName)).join(" - "), skor: teams.every((x) => sc(x) != null) ? teams.map(sc).join("-") : null,
    durum: c.status?.type?.description, turnuva: e.league?.name || e.season?.displayName, tarih_tr: trTime(e.date), iso: e.date };
}
export async function espnFootball(team) {
  const t = await espnFindTeam(team);
  if (!t) return null;
  // "all": takımın tüm turnuvalardaki maçları tek istekte (geçmiş + fikstür)
  const all = (await Promise.all([
    getJSON(`${ESPN}/all/teams/${t.id}/schedule`).then((d) => d.events || []).catch(() => []),
    getJSON(`${ESPN}/all/teams/${t.id}/schedule?fixture=true`).then((d) => d.events || []).catch(() => []),
  ])).flat();
  const seen = new Set(); const ev = all.filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => a.date.localeCompare(b.date));
  const now = Date.now();
  const past = ev.filter((e) => e.competitions?.[0]?.status?.type?.completed);
  const live = ev.filter((e) => e.competitions?.[0]?.status?.type?.state === "in");
  const next = ev.filter((e) => new Date(e.date) > now && !e.competitions?.[0]?.status?.type?.completed);
  return { takim: trTeam(t.displayName), logo: t.logos?.[0]?.href || "", lig: Object.keys(ESPN_LEAGUES).find((k) => ESPN_LEAGUES[k] === t.league) || "super_lig", canli: live.map(espnEvent), son_maclar: past.slice(-4).reverse().map(espnEvent), siradaki_maclar: next.slice(0, 4).map(espnEvent),
    not: "Saatler Türkiye saatidir." };
}
// Bugünün (veya verilen günün) maçları ve canlı skorlar
export async function matchesOn(league = "super_lig", date) {
  const slug = ESPN_LEAGUES[league] || "tur.1";
  const d = date ? `?dates=${String(date).replace(/-/g, "").slice(0, 8)}` : "";
  const j = await getJSON(`${ESPN}/${slug}/scoreboard${d}`);
  return { lig: j.leagues?.[0]?.name, maclar: (j.events || []).map(espnEvent), not: (j.events || []).length ? undefined : "Bu tarihte maç yok." };
}

export async function football(team) {
  const e = await espnFootball(team).catch(() => null);
  if (e) {
    // ESPN'de Türkiye Kupası yok: TheSportsDB'deki son maç daha yeniyse ekle
    try {
      const SDB = "https://www.thesportsdb.com/api/v1/json/123";
      const t = (await getJSON(`${SDB}/searchteams.php?t=${encodeURIComponent(team)}`)).teams?.find((x) => x.strSport === "Soccer");
      const last = t && (await getJSON(`${SDB}/eventslast.php?id=${t.idTeam}`)).results?.[0];
      const iso = last && new Date((last.strTimestamp || `${last.dateEvent}T${last.strTime || "00:00:00"}`) + (/Z$|[+-]\d\d/.test(last.strTimestamp || "") ? "" : "Z")).toISOString();
      if (last && last.intHomeScore != null && (!e.son_maclar[0] || iso > e.son_maclar[0].iso)) {
        e.son_maclar.unshift({ mac: `${last.strHomeTeam} - ${last.strAwayTeam}`, skor: `${last.intHomeScore}-${last.intAwayScore}`, durum: "Full Time", turnuva: last.strLeague, tarih_tr: trTime(iso), iso,
          ev: { ad: last.strHomeTeam, skor: last.intHomeScore }, dep: { ad: last.strAwayTeam, skor: last.intAwayScore }, bitti: true });
        e.son_maclar = e.son_maclar.slice(0, 4);
      }
    } catch {}
    return e;
  }
  const SDB = "https://www.thesportsdb.com/api/v1/json/123";
  const t = (await getJSON(`${SDB}/searchteams.php?t=${encodeURIComponent(team)}`)).teams?.find((x) => x.strSport === "Soccer");
  if (!t) return { error: "Takım bulunamadı" };
  const fmt = (e) => ({ match: e.strEvent, league: e.strLeague, date: e.strTimestamp || `${e.dateEvent} ${e.strTime || ""}`,
    score: e.intHomeScore != null ? `${e.intHomeScore}-${e.intAwayScore}` : null });
  const [last, next] = await Promise.all([getJSON(`${SDB}/eventslast.php?id=${t.idTeam}`), getJSON(`${SDB}/eventsnext.php?id=${t.idTeam}`)]);
  return { team: t.strTeam, last: (last.results || []).slice(0, 3).map(fmt), next: (next.events || []).slice(0, 3).map(fmt),
    note: "Saatler UTC olabilir; Türkiye saati için 3 saat ekle." };
}

// ESPN'in herkese açık puan durumu (anahtar gerektirmez, tarayıcıdan erişilebilir)
const ESPN_LEAGUES = { super_lig: "tur.1", "1_lig": "tur.2", premier_league: "eng.1", la_liga: "esp.1", serie_a: "ita.1",
  bundesliga: "ger.1", ligue_1: "fra.1", champions_league: "uefa.champions", europa_league: "uefa.europa" };
export async function leagueTable(league = "super_lig") {
  const slug = ESPN_LEAGUES[league] || "tur.1";
  const path = `apis/v2/sports/soccer/${slug}/standings`;   // reklam engelleyiciler bazen site.api'yi engelliyor
  const d = await getJSON(`https://site.web.api.espn.com/${path}`).catch(() => getJSON(`https://site.api.espn.com/${path}`));
  const groups = (d.children || []).map((ch) => ({
    grup: ch.name,
    tablo: (ch.standings?.entries || []).map((e) => {
      const st = Object.fromEntries((e.stats || []).map((s) => [s.name, s.value]));
      return { sira: st.rank, takim: trTeam(e.team.displayName), puan: st.points, oynanan: st.gamesPlayed, g: st.wins, b: st.ties, m: st.losses, averaj: st.pointDifferential };
    }).sort((a, b) => a.sira - b.sira),
  }));
  return { lig: d.name, sezon: d.seasons?.[0]?.displayName, gruplar: groups, not: "Takım adları İngilizce yazımla (Fenerbahce = Fenerbahçe, Besiktas = Beşiktaş)." };
}

async function market() {
  const [cg, fx] = await Promise.all([
    getJSON("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether,tether-gold&vs_currencies=try,usd&include_24hr_change=true").catch(() => null),
    getJSON("https://api.frankfurter.dev/v1/latest?base=USD&symbols=TRY,EUR,GBP").catch(() => null),
  ]);
  const usdTry = cg?.tether?.try || fx?.rates?.TRY;
  const out = { tarih: new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) };
  if (usdTry) out.dolar_tl = +usdTry.toFixed(3);
  if (fx?.rates && usdTry) { out.euro_tl = +(usdTry / fx.rates.EUR).toFixed(3); out.sterlin_tl = +(usdTry / fx.rates.GBP).toFixed(3); }
  if (cg?.["tether-gold"]?.try) out.gram_altin_tl = Math.round(cg["tether-gold"].try / 31.1035);
  if (cg?.bitcoin) out.bitcoin = { tl: cg.bitcoin.try, usd: cg.bitcoin.usd, degisim_24s: +cg.bitcoin.usd_24h_change.toFixed(2) };
  if (cg?.ethereum) out.ethereum = { tl: cg.ethereum.try, usd: cg.ethereum.usd, degisim_24s: +cg.ethereum.usd_24h_change.toFixed(2) };
  out.not = "Dolar anlık piyasa (USDT/TL) kuru; euro ve sterlin ECB çaprazından hesaplandı. Gram altın uluslararası ons fiyatından hesaplanır, kuyumcu fiyatı biraz farklı olabilir.";
  return out;
}

async function prayerTimes(city, date) {
  const c = city || settings.get().city || "İstanbul";
  const d = date ? new Date(date) : new Date();
  const ds = `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
  const j = await getJSON(`https://api.aladhan.com/v1/timingsByCity/${ds}?city=${encodeURIComponent(c)}&country=Turkey&method=13`);
  const t = j.data?.timings || {};
  return { sehir: c, tarih: j.data?.date?.readable, hicri: `${j.data?.date?.hijri?.day} ${j.data?.date?.hijri?.month?.en} ${j.data?.date?.hijri?.year}`,
    imsak: t.Imsak, gunes: t.Sunrise, ogle: t.Dhuhr, ikindi: t.Asr, aksam: t.Maghrib, yatsi: t.Isha };
}

async function readPage(url) {
  const r = await fetch(`https://r.jina.ai/${url}`, { headers: { Accept: "text/plain" } });
  return r.ok ? { text: (await r.text()).slice(0, 6000) } : { error: `Sayfa okunamadı (${r.status})` };
}

export async function runTool(name, args, key, model, onEvent) {
  switch (name) {
    case "web_search": onEvent?.("search", args.query); return webSearch(args.query);
    case "get_weather": onEvent?.("search", "hava durumu"); return getWeather(args.city, args.days);
    case "football": onEvent?.("search", args.team); return football(args.team);
    case "todays_matches": onEvent?.("search", "maç programı"); return matchesOn(args.league, args.date);
    case "market": onEvent?.("search", "piyasalar"); return market();
    case "prayer_times": onEvent?.("search", "namaz vakitleri"); return prayerTimes(args.city, args.date);
    case "set_volume": { const v = Math.max(5, Math.min(100, Math.round(args.level))); settings.set({ ...settings.get(), volume: v }); return { ok: true, ses: v, not: "Gece 23:00-08:00 arası ses otomatik yarıya iner." }; }
    case "todo": {
      if (args.action === "add") { (args.items || []).forEach((x) => todo.add(x)); onEvent?.("changed"); return { ok: true, liste: todo.all().map((x) => x.text) }; }
      if (args.action === "remove") { const r = (args.items || []).map((x) => todo.remove(x)); onEvent?.("changed"); return { silinen: r.filter(Boolean), bulunamayan: (args.items || []).filter((_, i) => !r[i]), liste: todo.all().map((x) => x.text) }; }
      if (args.action === "clear") { todo.clear(); onEvent?.("changed"); return { ok: true }; }
      return { liste: todo.all().map((x) => x.text) };
    }
    case "pc_control": {
      const { action, ...rest } = args;
      onEvent?.("search", "bilgisayar");
      return await pcCommand(action, rest, action === "ping" ? 6000 : 10000);
    }
    case "tv_control": {
      onEvent?.("search", "televizyon");
      const { tvControl } = await import("./tv.js");
      const r = await tvControl(args.op, args.value);
      try { window.__dlog?.("tv_cagri", { args, sonuc: JSON.stringify(r).slice(0, 250) }); } catch {}
      return r;
    }
    case "deep_think": {
      // Akıllı modeller ücretsizde ~1 dk sürüyor: arka planda düşün, hazır olunca Jarvis kendisi söylesin
      const q = args.question;
      smartGenerate(key, [{ text: `${q}\n\nTürkçe cevap ver. Cevap sesli okunacak: madde işareti, tablo, kod bloğu ve sembol kullanma; doğal konuşma cümleleriyle, gereksiz uzatmadan anlat.` }])
        .then((r) => ui.announce?.(r.text
          ? `(Otomatik duyuru) Sahibin az önce şunu sormuştu: "${q}". Derin düşünme sonucu hazır, bunu doğal bir dille ve kısaltmadan aktar, soru sorma: ${r.text}`
          : `(Otomatik duyuru) Sahibine kısaca söyle: "${q}" sorusu için akıllı modele ulaşamadın (${r.error}). Tek cümle.`));
      return { durum: "Arka planda düşünülüyor, cevap yaklaşık bir dakika içinde hazır olunca otomatik söylenecek. Sahibine bunu tek cümleyle söyle (örn. 'Bunu iyice düşünüp birazdan söyleyeceğim efendim')." };
    }
    case "claude_code": {
      if (args.op === "list") return await pcCommand("claude_projects", {});
      if (args.op === "status") return await pcCommand("claude_status", {});
      const r = args.op === "video" ? await pcCommand("futbol_video", { konu: args.task || "" }, 20000)
        : args.op === "reply" ? await pcCommand("claude_reply", { id: args.id, message: args.task }, 20000)
        : await pcCommand("claude_task", { project: args.project, task: args.task }, 20000);
      if (r.ok) ui.watchClaude?.(r.id, r.proje);
      return r.ok ? { ok: true, proje: r.proje, not: "Başladı. Bitince sonucu sen kendin duyuracaksın; şimdi kısaca 'başladı' de." } : r;
    }
    case "read_screen": {
      onEvent?.("search", "ekrana bakıyorum");
      const shot = await pcCommand("screen", {}, 25000);
      if (!shot?.jpeg) return shot;
      const r = await smartGenerate(key, [{ inlineData: { mimeType: "image/jpeg", data: shot.jpeg } }, { text: `Bu, sahibimin bilgisayar ekranının görüntüsü. İstek: ${args.question}\nTürkçe cevap ver. Bir metni okuman istenirse metni olduğu gibi, sesli okunacak şekilde ver (kod bloklarını ve sembolleri atla, uzun ise ilk ~150 kelimeyi ver ve devamı olduğunu söyle). Ekranda olmayan bir şeyi uydurma.` }], ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]);
      const text = r.text;
      return text ? { ekran: text } : { error: r.error || "Ekran okunamadı" };
    }
    case "start_timer": {
      const ms = ((+args.minutes || 0) * 60 + (+args.seconds || 0)) * 1000;
      if (ms < 1000) return { error: "Süre yok" };
      const at = new Date(Date.now() + ms).toISOString();
      const id = reminders.add(at, args.label || "Zamanlayıcı", "timer"); onEvent?.("changed");
      return { ok: true, id, bitis: new Date(at).toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul" }) };
    }
    case "league_table": onEvent?.("search", "puan durumu"); return leagueTable(args.league);
    case "end_conversation": ui.endConversation?.(); return { ok: true, not: "Kısa bir veda cümlesi söyle (örn. 'Rica ederim efendim'), soru sorma." };
    case "read_page": onEvent?.("search", "sayfa okunuyor"); return readPage(args.url);
    case "save_note": notes.add(args.text); onEvent?.("changed"); return { ok: true };
    case "search_memory": { const r = archive.search(args.query); return r.length ? { results: r.map((x) => ({ tarih: x.at.slice(0, 16), sahibi: x.u, jarvis: x.j })) } : { results: [], not: "Arşivde bulunamadı" }; }
    case "delete_note": notes.remove(args.index); onEvent?.("changed"); return { ok: true };
    case "set_reminder": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const id = reminders.add(t.toISOString(), args.text, "reminder", parseRepeat(args.repeat)); onEvent?.("changed"); return { ok: true, id, tekrar: args.repeat || "yok" };
    }
    case "schedule_device": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const act = { target: args.target, device: args.device || "", op: args.op, value: args.value ?? null };
      // Cihazı şimdiden bul: zamanı gelince ad yüzünden ıskalamasın
      if (args.target !== "tv" && !/dyson|temizleyic|nemlendir/i.test(act.device)) {
        const hm = await import("./home.js");
        const d = await hm.find(act.device).catch(() => null);
        if (!d) { const l = await hm.homeControl({ op: "list" }); return { error: `"${act.device}" adında cihaz bulamadım; aşağıdaki listeden doğru adla tekrar kur`, cihazlar: l.cihazlar?.map((x) => x.ad) }; }
        act.deviceId = d.id;
      }
      const ad = args.target === "tv" ? "Televizyon" : (args.device || "cihaz");
      const OPS = { on: "aç", off: "kapat", temperature: `${args.value} dereceye ayarla`, level: `seviye ${args.value}`, mode: `${args.value} moduna al`, volume: `ses ${args.value}`, app: `${args.value} aç`, channel: `kanal ${args.value}` };
      const text = `${ad}: ${OPS[args.op] || args.op}`;
      const id = reminders.add(t.toISOString(), text, "device", parseRepeat(args.repeat), act); onEvent?.("changed");
      return { ok: true, id, kurulan: t.toLocaleString("tr-TR"), komut: text, tekrar: args.repeat || "yok" };
    }
    case "show_screen": return ui.showScreen?.(args.screen) ? { ok: true, ekran: args.screen } : { error: "Bu ekran yok" };
    case "set_alarm": {
      const t = new Date(args.time);
      if (isNaN(t)) return { error: "Geçersiz zaman" };
      const id = reminders.add(t.toISOString(), args.label || "Alarm", "alarm", parseRepeat(args.repeat)); onEvent?.("changed");
      window.__dlog?.("alarm_kuruldu", { arg: args.time, at: t.toISOString() });
      return { ok: true, id, kurulan: t.toLocaleString("tr-TR") };
    }
    case "play_music": {
      if (!ui.playMusic) return { error: "Müzik hazır değil" };
      try { const r = await ui.playMusic(args.query, args.type || "track", !!args.spotify); return r ? { ok: true, caliyor: r } : { error: "Bulunamadı" }; }
      catch (e) { return { error: e.message }; }
    }
    case "music_control": try { await ui.musicControl(args.action); return { ok: true }; } catch (e) { return { error: e.message }; }
    case "smart_home": {
      onEvent?.("search", "akıllı ev");
      const { homeControl, deviceDump } = await import("./home.js");
      const r = await homeControl(args);
      try { window.__dlog?.("home_cagri", { args, sonuc: JSON.stringify(r).slice(0, 300), cihazlar: await deviceDump() }); } catch {}
      return r;
    }
    case "english_course": {
      if (!kurs.ready() && args.op !== "sync") { const r = await kurs.sync(); if (!r.ok) return { error: "Kurs henüz bu cihaza inmedi; bilgisayar açıkken otomatik iner.", ayrinti: r.error }; }
      const d = kurs.data();
      switch (args.op) {
        case "sync": return await kurs.sync();
        case "close": { const n = ui.closeOverlays?.() || 0; return n ? { ok: true, not: "Ders kapandı, kaldığı yer kayıtlı." } : { ok: true, not: "Açık ders penceresi yoktu." }; }
        case "lesson": { ui.showScreen?.("ingilizce"); const ok = kurs.startLesson(); return ok ? { ok: true, not: "Ders ekranda açıldı. Kısaca cesaretlendir, sonra sus." } : { error: "Hazır ders yok", oneri: "new_lesson ile hazırlayabilirim" }; }
        case "review": { ui.showScreen?.("ingilizce"); kurs.startReview(); return { ok: true, kart: kurs.dueCards(d).length }; }
        case "new_lesson": { ui.showScreen?.("ingilizce"); const L = await kurs.makeLesson(); return { ok: true, ders: L.no, baslik: L.baslik, konu: L.konu }; }
        case "practice": {
          const nx = kurs.nextLesson(d), last = Object.keys(d.bitenler).map(Number).sort((a, b) => b - a)[0];
          const words = [last && d.dersler[last], nx].filter(Boolean).flatMap((L) => L.adimlar.flatMap((a) => a.kelimeler || [])).slice(0, 20);
          return { tekrar_kartlari: kurs.dueCards(d).slice(0, 10).map((c) => ({ soru: c.soru, cevap: c.cevap[0] })), kelimeler: words.map(([en, tr]) => ({ en, tr })), konu: nx?.konu, zayif: d.profil.zayif };
        }
        default: return { ozet: kurs.summary(), plan: d.plan.map((p, i) => `${i + 1}. hafta: ${p[0]} (${p[1]})`), son_duzeltmeler: Object.entries(d.geri).slice(-1)[0]?.[1] };
      }
    }
    case "video_stats": {
      onEvent?.("search", "istatistiklere bakıyorum");
      const { videoStats } = await import("./stats.js");
      return await videoStats();
    }
    case "show_video": {
      const r = await pcCommand("latest_video", {}, 15000);
      if (!r?.ok) return r;
      await ui.showVideo(r.video, r.ad);
      return { ok: true, ad: r.ad, tarih: r.tarih, not: "Video açıldı; sen susunca oynayacak. Çok kısa bir şey söyle." };
    }
    case "now_playing": try { return await ui.nowPlaying(); } catch (e) { return { error: e.message }; }
    case "delete_reminder": reminders.remove(args.id); onEvent?.("changed"); return { ok: true };
    default: return { error: "bilinmeyen araç" };
  }
}

/** Kullanıcı metnine cevap üretir. onEvent: ("search", sorgu) | ("changed") */
export async function ask(text, onEvent) {
  const key = settings.get().geminiKey;
  if (!key) throw new Error("Gemini API anahtarı ayarlanmamış");
  const model = await chooseModel(key);
  const contents = [...history.get(), { role: "user", parts: [{ text }] }];

  for (let step = 0; step < 5; step++) {
    let j;
    try {
      j = await call(`models/${model}:generateContent`, {
        systemInstruction: { parts: [{ text: systemPrompt() }] },
        contents, tools: TOOLS,
        generationConfig: { temperature: 0.7, maxOutputTokens: 800, ...(/gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}) },
      }, key);
    } catch (e) {
      if (e.status === 429) return "Efendim, Gemini'nin ücretsiz kotası şimdilik doldu. Biraz sonra tekrar deneyelim.";
      throw e;
    }
    const content = j.candidates?.[0]?.content;
    if (!content) return "Bunu cevaplayamadım efendim.";
    contents.push(content);
    const calls = (content.parts || []).filter((p) => p.functionCall);
    if (!calls.length) {
      history.set(contents);
      const answer = (content.parts || []).map((p) => p.text || "").join("").trim();
      archive.add(text, answer);
      return answer;
    }
    const responses = [];
    for (const c of calls) {
      let out;
      try { out = await runTool(c.functionCall.name, c.functionCall.args || {}, key, model, onEvent); }
      catch (e) { out = { error: e.message }; }
      responses.push({ functionResponse: { name: c.functionCall.name, response: out } });
    }
    contents.push({ role: "user", parts: responses });
  }
  history.set(contents);
  return "Bu biraz karışık oldu efendim, tekrar sorar mısınız?";
}

export const currentModel = () => chooseModel(settings.get().geminiKey);

function parseRepeat(r) {
  if (!r) return null;
  r = String(r).trim().toLowerCase();
  if (["daily","weekdays","weekend"].includes(r)) return r;
  const d = r.split(/[ ,]+/).map(Number).filter((n) => n >= 0 && n <= 6);
  return d.length ? [...new Set(d)] : null;
}

// Akıllı modeller günde ~20 istek: kota dolunca sıradakine geç, hangisinin dolduğunu gün boyu hatırla
const SMART = ["gemini-4-hydrogen", "gemini-4-helium", "gemini-helium", "gemini-3.8-flash", "gemini-3.1-flash-lite"];
async function smartGenerate(key, parts, models = SMART) {
  const day = new Date().toDateString();
  let full = {}; try { full = JSON.parse(localStorage.getItem("jarvis.quotaFull") || "{}"); } catch {}
  if (full.day !== day) full = { day, m: [] };
  let lastErr = "";
  for (const m of models) {
    if (full.m.includes(m) && m !== models[models.length - 1]) continue;
    try {
      const r = await fetch(`${API}/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts }] }), signal: AbortSignal.timeout(models === SMART ? 120000 : 20000) });
      const j = await r.json();
      if (r.status === 429 || r.status === 404 || r.status === 503) { if (r.status === 429) { full.m.push(m); localStorage.setItem("jarvis.quotaFull", JSON.stringify(full)); } lastErr = j?.error?.message || r.status; continue; }
      const text = j?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      if (text) return { text, model: m };
      lastErr = j?.error?.message || "boş cevap";
    } catch (e) { lastErr = e.message; }
  }
  return { error: "Akıllı modellere ulaşılamadı: " + String(lastErr).slice(0, 120) };
}
