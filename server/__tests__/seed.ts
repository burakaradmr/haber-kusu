// API testlerinin dayandığı uydurma müşteri verisi.
import fs from "node:fs";
import path from "node:path";
import { db, logFilteredChat, newId, updateSettings, UPLOADS_DIR, upsertProfile } from "../db.js";

export function seedIfEmpty(): void {
  updateSettings({ companyName: "ABC Danışmanlık", prefixes: ["ABC"] });
  const countRow = db.prepare("SELECT COUNT(*) AS c FROM workspaces").get() as { c: number };
  if (countRow.c > 0) return;

  const now = Date.now();
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const futureIso = (daysAhead: number, hour = 10) => {
    const d = new Date(now + daysAhead * 86_400_000);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };

  const workspaces = [
    {
      id: "ws_burak",
      group: "ABC - Burak",
      prefix: "ABC",
      client: "Burak",
      role: "Kurucu · Ürün & Büyüme",
      color: "#2F6846",
      unread: 1,
      profile: {
        summary: "Burak samimi ve net cevaplar ister; gereksiz giriş cümlelerini sevmez, doğrudan sonuca ve öneriye odaklanır.",
        tone: "Samimi, doğrudan ve net",
        preferredLength: "kisa" as const,
        responseSpeed: "normal" as const,
        doList: [
          "Doğrudan çözümü ve kendi önerini 2-3 maddede yaz",
          "Samimi ama profesyonel bir dil kullan ('Selam Burak' uygun)",
          "Karar gerektiren yerde net seçenek sun",
        ],
        dontList: [
          "Uzun kurumsal giriş/kapanış kalıpları kullanma",
          "Sadece onaylayıp geçme; risk varsa açıkça söyle",
        ],
        manualNotes: "Cuma öğleden sonra yoğun olur, teslimleri Perşembe akşamı paylaşmak iyi oluyor.",
        confidence: 0.94,
        analyzedMessageCount: 4,
      },
      messages: [
        { sender: "Burak", dir: "inbound", body: "Selam knk, yeni kampanya sayfasının mobil görünümü ne durumda? Uzatmadan direkt link + kalan 2 işi atar mısın", mins: 340 },
        { sender: "ABC Ekip", dir: "outbound", body: "Selam Burak, mobil önizleme hazır. Kalan 2 iş: ödeme formunda iOS klavye kayması ve WhatsApp destek butonu. Akşam 18:00'e ikisini de kapatıyoruz.", mins: 325 },
        { sender: "Burak", dir: "inbound", body: "Süper, net cevap için sağ ol. Bir de fiyat tablosundaki yıllık plan indirimini %20 değil %25 yapalım, bence dönüşüm artar. Sen ne dersin?", mins: 120 },
        { sender: "Burak", dir: "inbound", body: "Yarın 14:00'te 15 dk hızlı gözden geçirelim, dosyayı da buraya bırakırsınız.", mins: 18 },
      ],
      todos: [
        { title: "iOS ödeme formu klavye kaymasını düzelt", details: "Mobil görünümde alt buton kapanıyor.", priority: "yuksek", due: futureIso(1, 12), done: 0, source: "ai_chat" },
        { title: "Fiyat tablosunda yıllık plan indirimini %25 olarak güncelle", details: "Burak %20 -> %25 önerdi, etki analizini de ekle.", priority: "normal", due: futureIso(1, 13), done: 0, source: "ai_chat" },
        { title: "Mobil önizleme linkini paylaş", details: "Staging deploy tamamlandı.", priority: "normal", due: null, done: 1, source: "manual" },
      ],
      events: [
        { title: "Kampanya sayfası 15 dk hızlı kontrol", desc: "Mobil görünüm ve %25 yıllık plan revizesi.", starts: futureIso(1, 14), type: "toplanti" },
        { title: "Canlıya alma (Launch)", desc: "DNS ve analitik kontrolleri sonrası yayın.", starts: futureIso(3, 17), type: "teslim" },
      ],
      sampleFile: {
        name: "ABC-Burak-Kampanya-Brief.txt",
        content: "ABC - Burak Kampanya Özeti\n- Hedef: Mobil dönüşüm artışı\n- Yıllık plan indirimi: %25\n- Yayın hedefi: Bu hafta Cuma\n",
        note: "Son revize kampanya özeti",
      },
    },
    {
      id: "ws_ahmet",
      group: "ABC - Ahmet",
      prefix: "ABC",
      client: "Ahmet Bey",
      role: "Genel Müdür · Kurumsal Müşteri",
      color: "#2C4A6E",
      unread: 2,
      profile: {
        summary: "Ahmet Bey kurumsal, resmi ve düzenli iletişim bekler; kararları yazılı rapor, tarih ve somut verilerle görmek ister.",
        tone: "Kurumsal, resmi ve ölçülü ('Siz' dili)",
        preferredLength: "detayli" as const,
        responseSpeed: "normal" as const,
        doList: [
          "Her zaman 'Ahmet Bey' ve 'siz' hitabını kullan",
          "Tarih, sorumlu kişi ve kapsamı maddeler halinde netleştir",
          "Sözleşme ve bütçe kalemlerini eksiksiz belirt",
        ],
        dontList: [
          "Gündelik/argo ifadeler veya emoji kullanma",
          "Belirsiz tarih ('yakında', 'bakarız') verme",
        ],
        manualNotes: "Yönetim kurulu sunumları Salı 09:30'da yapılır; dokümanları Pazartesi 16:00'dan önce ister.",
        confidence: 0.96,
        analyzedMessageCount: 4,
      },
      messages: [
        { sender: "Ahmet Bey", dir: "inbound", body: "Merhaba, Q4 danışmanlık sözleşmesinin güncel revizyonunu ve ek bütçe kırılımını incelemek üzere paylaşmanızı rica ederim.", mins: 540 },
        { sender: "ABC Ekip", dir: "outbound", body: "Merhaba Ahmet Bey, Q4 sözleşme taslağı (v2.3) ve kalem bazlı bütçe tablosunu çalışma alanına yükledik. Pazartesi 15:00'e kadar geri bildiriminizi alabilirsek revizyonları aynı gün tamamlayabiliriz.", mins: 500 },
        { sender: "Ahmet Bey", dir: "inbound", body: "Teşekkür ederim. 4. maddedeki gizlilik süresi 2 yıl yerine 3 yıl olarak güncellenebilir mi? Hukuk birimimizin onayı için yazılı teyit rica ediyorum.", mins: 95 },
        { sender: "Ahmet Bey", dir: "inbound", body: "Ayrıca Çarşamba günü 11:00'de yönetim kurulu öncesi son mutabakat toplantısını teyit edebilir misiniz?", mins: 42 },
      ],
      todos: [
        { title: "Sözleşme 4. madde gizlilik süresini 3 yıla çıkar", details: "Hukuk birimi onayı için kırmızı işaretli revizyon + yazılı teyit.", priority: "yuksek", due: futureIso(1, 16), done: 0, source: "ai_chat" },
        { title: "Çarşamba 11:00 mutabakat toplantısı gündemini gönder", details: "Bütçe kırılımı ve teslim takvimi dahil.", priority: "normal", due: futureIso(2, 10), done: 0, source: "ai_chat" },
      ],
      events: [
        { title: "Yönetim kurulu öncesi mutabakat toplantısı", desc: "Q4 sözleşme ve bütçe son onayı.", starts: futureIso(2, 11), type: "toplanti" },
        { title: "Sözleşme nihai imza teslimi", desc: "Islak/e-imza tamamlanması.", starts: futureIso(5, 16), type: "teslim" },
      ],
      sampleFile: {
        name: "Q4-Sozlesme-Taslagi-v2.3.txt",
        content: "Q4 Danışmanlık Sözleşmesi (Taslak v2.3)\nMadde 4 - Gizlilik: 2 yıl -> 3 yıl olarak revize edilecek.\nBütçe: Onay bekliyor.\n",
        note: "Hukuk revizyonu bekleyen sürüm",
      },
    },
    {
      id: "ws_ali",
      group: "ABC - Ali",
      prefix: "ABC",
      client: "Ali",
      role: "Operasyon Direktörü",
      color: "#9A5B25",
      unread: 1,
      profile: {
        summary: "Ali mesajlara geç dönülmesini hiç sevmez; hızlı teyit ve tek bakışta okunabilen kısa özet bilgi yeterlidir.",
        tone: "Hızlı, seri ve aksiyon odaklı",
        preferredLength: "kisa" as const,
        responseSpeed: "acil" as const,
        doList: [
          "İlk 5-10 dakika içinde kısa durum teyidi dön",
          "Tek satır durum + varsa net saat ver (ör: 'Hazır, 16:30'da yayında')",
          "Uzun detayları dosya olarak bırak, sohbete sadece 2 maddelik özet yaz",
        ],
        dontList: [
          "Cevabı geciktirme; bilgi tam değilse bile 'Bakıyorum, 15 dk içinde dönüyorum' yaz",
          "Paragraflar dolusu açıklama yazma",
        ],
        manualNotes: "Saha ekibini yönettiği için sürekli hareket halinde, mobilden hızlıca okuyup geçiyor.",
        confidence: 0.93,
        analyzedMessageCount: 3,
      },
      messages: [
        { sender: "Ali", dir: "inbound", body: "Depo sevkiyat panelindeki CSV dışa aktarma hâlâ dönmedi, saha ekibi bekliyor. Durum ne?", mins: 260 },
        { sender: "ABC Ekip", dir: "outbound", body: "Gördüm Ali, 10 dk içinde düzeltip haber veriyorum.", mins: 256 },
        { sender: "Ali", dir: "inbound", body: "Tamam hızlı dönüş için eyvallah. Bugün 17:00'den önce biterse bana sadece 'hazır' + yeni link at yeter, uzun rapor gerekmez.", mins: 25 },
      ],
      todos: [
        { title: "CSV dışa aktarma hatasını çözüp 17:00 öncesi bildir", details: "UTF-8 BOM ekleyip Excel'de Türkçe karakterleri doğrula.", priority: "yuksek", due: futureIso(0, 17), done: 0, source: "ai_chat" },
      ],
      events: [
        { title: "CSV dışa aktarma teslim saati", desc: "Saha ekibi kapanış raporu öncesi teslim.", starts: futureIso(0, 17), type: "teslim" },
      ],
      sampleFile: {
        name: "Saha-Sevkiyat-Ornek.csv",
        content: "siparis_no,sube,durum\n1042,Antalya,Hazir\n1043,Izmir,Yolda\n",
        note: "Test için kullanılan örnek sevkiyat CSV",
      },
    },
    {
      id: "ws_zeynep",
      group: "ABC - Zeynep",
      prefix: "ABC",
      client: "Zeynep",
      role: "Marka & Tasarım Lideri",
      color: "#7C3E58",
      unread: 0,
      profile: {
        summary: "Zeynep görsel detaylara önem verir, sıcak ama yapıcı bir dil kullanır; karar öncesi alternatifleri görmeyi sever.",
        tone: "Sıcak, iş birlikçi ve tasarım odaklı",
        preferredLength: "orta" as const,
        responseSpeed: "esnek" as const,
        doList: [
          "Tasarım kararlarında 2 alternatif ve nedenini paylaş",
          "Ekran görüntüsü veya dosya linkiyle somutlaştır",
        ],
        dontList: [
          "Görsel detayları atlayıp sadece teknik jargonla yanıt verme",
        ],
        manualNotes: "Marka kılavuzundaki sıcak taş tonlarına çok dikkat ediyor.",
        confidence: 0.88,
        analyzedMessageCount: 2,
      },
      messages: [
        { sender: "Zeynep", dir: "inbound", body: "Merhabalar! Yeni onboarding ekranları harika görünüyor, renk paleti çok temiz olmuş. Sadece başlık tipografisi için 2 farklı seçenek görebilir miyiz?", mins: 420 },
        { sender: "ABC Ekip", dir: "outbound", body: "Merhaba Zeynep, çok sevindik! Yarın öğlene kadar serif ve humanist sans-serif olmak üzere 2 alternatif hazırlayıp dosyalar sekmesine yükleyeceğiz.", mins: 390 },
      ],
      todos: [
        { title: "Onboarding başlığı için 2 tipografi alternatifi hazırla", details: "Dosyalar sekmesine PDF olarak yükle.", priority: "normal", due: futureIso(1, 13), done: 0, source: "ai_chat" },
      ],
      events: [
        { title: "Tasarım revizyon paylaşımı", desc: "2 tipografi alternatifi sunumu.", starts: futureIso(1, 13), type: "teslim" },
      ],
      sampleFile: {
        name: "Marka-Renk-Paleti.txt",
        content: "Zemin: #F6F4EF (Sıcak Kağıt)\nYüzey: #FFFFFF\nVurgu: #2F6846 (Orman Yeşili)\nMetin: #1F1D1A\n",
        note: "Onaylı renk kodları",
      },
    },
  ];

  const insertWs = db.prepare(`
    INSERT INTO workspaces (id, whatsapp_group_name, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  const insertMsg = db.prepare(`
    INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);
  const insertTodo = db.prepare(`
    INSERT INTO todos (id, workspace_id, title, details, priority, due_date, completed, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertEvent = db.prepare(`
    INSERT INTO calendar_events (id, workspace_id, title, description, starts_at, ends_at, event_type, completed, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?, 0, ?)
  `);
  const insertFile = db.prepare(`
    INSERT INTO files (id, workspace_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, source, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'whatsapp', ?, ?)
  `);

  for (const w of workspaces) {
    insertWs.run(w.id, w.group, w.prefix, w.client, w.role, w.color, w.unread, iso(600));
    upsertProfile({
      workspaceId: w.id,
      ...w.profile,
      updatedAt: iso(15),
    });
    for (const m of w.messages) {
      insertMsg.run(newId("msg"), w.id, m.sender, m.dir, m.body, iso(m.mins));
    }
    for (const t of w.todos) {
      insertTodo.run(newId("todo"), w.id, t.title, t.details, t.priority, t.due, t.done, t.source, iso(100));
    }
    for (const e of w.events) {
      insertEvent.run(newId("evt"), w.id, e.title, e.desc, e.starts, e.type, iso(120));
    }
    const wsDir = path.join(UPLOADS_DIR, w.id);
    fs.mkdirSync(wsDir, { recursive: true });
    const storedName = `${newId("file")}_${w.sampleFile.name}`;
    const fullPath = path.join(wsDir, storedName);
    fs.writeFileSync(fullPath, w.sampleFile.content, "utf-8");
    insertFile.run(
      newId("fil"),
      w.id,
      w.sampleFile.name,
      storedName,
      w.sampleFile.name.endsWith(".csv") ? "text/csv" : "text/plain",
      Buffer.byteLength(w.sampleFile.content),
      w.client,
      w.sampleFile.note,
      iso(180)
    );
  }

  // Seed realistic filtered-out personal WhatsApp chats so the smart filter audit log is immediately visible
  const sampleLogs = [
    { chatName: "ABC - Burak", senderName: "Burak", messagePreview: "Yarın 14:00'te 15 dk hızlı gözden geçirelim...", matched: true, matchedPrefix: "ABC", reason: "'ABC' şirket ön eki ile eşleşti." },
    { chatName: "Aile Grubu", senderName: "Annem", messagePreview: "Akşam yemeğe geliyor musun oğlum?", matched: false, matchedPrefix: null, reason: "Tanımlı ön eklerle (ABC) eşleşmiyor; kişisel/ilgisiz sohbet olarak filtrelendi." },
    { chatName: "Halı Saha Perşembe", senderName: "Mert", messagePreview: "Bu hafta 21:00 saha tamam, 1 kişi eksik.", matched: false, matchedPrefix: null, reason: "Tanımlı ön eklerle (ABC) eşleşmiyor; kişisel/ilgisiz sohbet olarak filtrelendi." },
    { chatName: "ABC - Ali", senderName: "Ali", messagePreview: "Bugün 17:00'den önce biterse sadece 'hazır' at yeter.", matched: true, matchedPrefix: "ABC", reason: "'ABC' şirket ön eki ile eşleşti." },
    { chatName: "Kargo Bildirim", senderName: "Yurtiçi", messagePreview: "Gönderiniz dağıtıma çıkmıştır.", matched: false, matchedPrefix: null, reason: "Tanımlı ön eklerle (ABC) eşleşmiyor; kişisel/ilgisiz sohbet olarak filtrelendi." },
    { chatName: "ABC - Ahmet", senderName: "Ahmet Bey", messagePreview: "Çarşamba 11:00 mutabakat toplantısını teyit edebilir misiniz?", matched: true, matchedPrefix: "ABC", reason: "'ABC' şirket ön eki ile eşleşti." },
    { chatName: "Üniversite Tayfa", senderName: "Can", messagePreview: "Hafta sonu kahve?", matched: false, matchedPrefix: null, reason: "Tanımlı ön eklerle (ABC) eşleşmiyor; kişisel/ilgisiz sohbet olarak filtrelendi." },
  ];
  for (const log of sampleLogs) {
    logFilteredChat(log);
  }
}
