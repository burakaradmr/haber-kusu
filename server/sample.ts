// Uydurma kişi ve sohbetler: `npm run demo` ve tarayıcıdaki deneme sayfası bununla açılır.
import fs from "node:fs";
import path from "node:path";
import { db, UPLOADS_DIR, upsertProfile } from "./db.js";
import { pickColor } from "./groups.js";
import "./company.js";
import "./media.js";
import "./tasks.js";

const FILES = path.resolve(process.cwd(), "demo", "files");
const DAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
const TO = ["pazara", "pazartesiye", "salıya", "çarşambaya", "perşembeye", "cumaya", "cumartesiye"];
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

type Media = { file: string; kind: "image" | "document"; name?: string; bytes: number; width?: number; height?: number };
const PHOTO: Record<string, Media> = {
  tahta: { file: "tahta.jpg", kind: "image", bytes: 61417, width: 1200, height: 900 },
  afis: { file: "afis.jpg", kind: "image", bytes: 39658, width: 900, height: 1200 },
  program: { file: "program.jpg", kind: "image", bytes: 46823, width: 1100, height: 800 },
  sahil: { file: "sahil.jpg", kind: "image", bytes: 25288, width: 1200, height: 800 },
  tepe: { file: "tepe.jpg", kind: "image", bytes: 15955, width: 900, height: 1100 },
  yonerge: { file: "odev-yonergesi.pdf", kind: "document", name: "Dönem projesi yönergesi.pdf", bytes: 30114 },
  salon: { file: "salon-sozlesmesi.pdf", kind: "document", name: "Salon kullanım formu.pdf", bytes: 27811 },
};
/** Kaç milisaniye önce, kim (null: sen), ne yazdı. */
type Line = [ago: number, who: string | null, body: string, media?: Media, id?: string];

export function seedSample(now = Date.now()): void {
  if (db.prepare("SELECT 1 FROM workspaces LIMIT 1").get()) return;
  const at = (ago: number) => new Date(now - ago).toISOString();
  const day = (list: string[], ahead: number) => list[new Date(now + ahead * DAY).getDay()]!;
  let n = 0;

  const chat = (id: string, name: string, opts: { group?: boolean; star?: boolean; unread?: number; note?: string }, lines: Line[]) => {
    const jid = `${id}@${opts.group ? "g.us" : "s.whatsapp.net"}`;
    db.prepare(`INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, avatar_color, unread_count, important, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, name, jid, opts.group ? "=" : "@", name, pickColor(name), opts.unread ?? 0, Number(!!opts.star), at(60 * DAY));
    if (opts.note) upsertProfile({
      workspaceId: id, summary: "", tone: "", preferredLength: "orta", responseSpeed: "normal",
      doList: [], dontList: [], manualNotes: opts.note, confidence: 0, analyzedMessageCount: 0, updatedAt: at(DAY),
    });
    for (const [ago, who, body, media, known] of lines) {
      const message = known ?? `ornek_${++n}`;
      db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(message, id, who ?? "Sen", who ? "inbound" : "outbound", body, at(ago));
      if (!media) continue;
      const dir = path.join(UPLOADS_DIR, id);
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(FILES, media.file), path.join(dir, media.file));
      db.prepare(`INSERT INTO files (id, workspace_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, source, note, created_at, message_id, kind, width, height)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'whatsapp', '', ?, ?, ?, ?, ?)`)
        .run(`dosya_${message}`, id, media.name ?? "Fotoğraf.jpg", media.file, media.kind === "image" ? "image/jpeg" : "application/pdf", media.bytes, who ?? "Sen", at(ago), message, media.kind, media.width ?? null, media.height ?? null);
    }
  };

  chat("ws_annem", "Annem", { star: true, unread: 1 }, [
    [2 * DAY, "Annem", "Yavrum hafta sonu geliyor musun"],
    [2 * DAY - HOUR, null, "Geliyorum anne, cumartesi öğlen orada olurum"],
    [25 * HOUR, "Annem", "Tamam canım"],
    [40 * MIN, "Annem", "Gelirken eczaneden ilacımı alır mısın, bitmek üzere", undefined, "ornek_ilac"],
  ]);
  chat("ws_hoca", "Selin Hoca", { star: true, unread: 2, note: "Resmi yaz, uzatma. Geç cevap verilmesini sevmiyor." }, [
    [4 * DAY, "Selin Hoca", "Merhaba, dönem projesi yönergesini paylaşıyorum."],
    [4 * DAY - 2 * MIN, "Selin Hoca", "[Dosya] Dönem projesi yönergesi.pdf", PHOTO.yonerge],
    [4 * DAY - HOUR, null, "Teşekkür ederim hocam, inceleyip konumu yazacağım."],
    [3 * HOUR, "Selin Hoca", "Konunuz uygun, başlayabilirsiniz."],
    [2 * HOUR, "Selin Hoca", "Sunum taslağını yarın öğlene kadar gönderebilir misiniz?", undefined, "ornek_taslak"],
  ]);
  chat("ws_duyuru", "2-B Duyuru", { group: true, unread: 3 }, [
    [100 * MIN, "Bölüm Sekreterliği", "[Görsel] Ara sınav programı ektedir", PHOTO.program],
    [90 * MIN, "Bölüm Sekreterliği", "Yarınki programlama sınavı iptal, yeni tarih haftaya açıklanacak", undefined, "ornek_iptal"],
    [80 * MIN, "Kaan", "ohh be 😂"],
    [75 * MIN, "Zeynep", "Veri tabanı aynı günde mi peki?"],
  ]);
  const casual = ["naber kanka", "kanka derse geliyon mu", "aynen", "kanka not var mı sende", "eyw", "akşam oynuyoz mu", "geldim kanka", "aynen kanka", "yemekhane çok kötü 😂", "olur kanka", "naptın sunumu"];
  chat("ws_kaan", "Kaan", { unread: 1 }, [
    ...casual.flatMap((body, i): Line[] => [[(12 - i) * 11 * HOUR, "Kaan", body], ...(i % 3 === 2 ? [[(12 - i) * 11 * HOUR - 5 * MIN, null, "tamam kanka"] as Line] : [])]),
    [5 * HOUR, "Kaan", "kanka maç kaçta"],
  ]);
  chat("ws_elif", "Elif", { unread: 1 }, [
    [3 * DAY, "Elif", "Başkan yardımcısı olarak salon işini sana veriyorum 🙂"],
    [3 * DAY - HOUR, null, "Tamamdır, yarın arayıp hallederim"],
    [2 * DAY, "Elif", "[Görsel] Afişin son hali bu, nasıl olmuş?", PHOTO.afis],
    [2 * DAY - HOUR, null, "Çok güzel olmuş, bastıralım"],
    [20 * HOUR, "Elif", `Sergi açılışı ${day(DAYS, 3)} günü saat 18.00'de, davetiyeler gitti`],
    [6 * HOUR, "Elif", "Salonun kalan ödemesini kime yapıyoruz?", undefined, "ornek_odeme"],
  ]);
  chat("ws_mert", "Mert", { unread: 1 }, [
    [2 * DAY, "Mert", "[Dosya] Salon kullanım formu.pdf", PHOTO.salon],
    [2 * DAY - 10 * MIN, "Mert", "Salonun kapı şifresi 4471, kaybetme", undefined, "ornek_sifre"],
    [2 * DAY - 20 * MIN, null, "Aldım, sağ ol"],
    [9 * HOUR, "Mert", `Salondan aradılar, açılış ${day(TO, 4)} kaldı diyorlar, haberin var mı?`],
  ]);
  chat("ws_kulup", "Fotoğraf Kulübü", { group: true }, [
    [5 * DAY, "Zeynep", "[Görsel] Sahil çekiminden", PHOTO.sahil],
    [5 * DAY - HOUR, "Elif", "[Görsel] Toplantıda tahtaya yazdıklarımız", PHOTO.tahta],
    [30 * HOUR, "Zeynep", "[Görsel] Bunu da sergiye koyalım mı?", PHOTO.tepe, "ornek_tepe"],
    [29 * HOUR, null, "Koyalım, 50x70 bastırıyorum"],
  ]);
  chat("ws_zeynep", "Zeynep", {}, [
    [26 * HOUR, null, "Fotoğrafların büyük halini atabilir misin?"],
    [25 * HOUR, "Zeynep", "Akşam atarım"],
    [22 * HOUR, "Zeynep", "Tamamdır 👍"],
  ]);

  db.prepare("INSERT INTO companies (id, name, created_at) VALUES ('co_sergi', 'Sergi ekibi', ?)").run(at(20 * DAY));
  for (const [id, kind, role] of [["ws_elif", "person", "Başkan"], ["ws_mert", "person", "Salon"], ["ws_kulup", "group", ""]])
    db.prepare("INSERT INTO company_chats (workspace_id, company_id, role, kind) VALUES (?, 'co_sergi', ?, ?)").run(id!, role!, kind!);

  db.prepare("INSERT INTO memory_flags (message_id, state) VALUES ('ornek_sifre', 'pinned')").run();

  const noon = (ahead: number) => { const d = new Date(now + ahead * DAY); d.setHours(12, 0, 0, 0); return d.toISOString(); };
  const todo = db.prepare(`INSERT INTO todos (id, workspace_id, title, details, priority, due_date, completed, source, created_at, status, message_id)
    VALUES (?, ?, ?, '', ?, ?, ?, 'manual', ?, ?, ?)`);
  todo.run("is_taslak", "ws_hoca", "Sunum taslağını gönder", "yuksek", noon(1), 0, at(HOUR), "doing", "ornek_taslak");
  todo.run("is_odeme", "ws_elif", "Salonun kalan ödemesini sor", "normal", noon(2), 0, at(5 * HOUR), "open", "ornek_odeme");
  todo.run("is_baski", "ws_kulup", "Tepe fotoğrafını 50x70 bastır", "normal", noon(3), 0, at(DAY), "open", "ornek_tepe");
  todo.run("is_afis", "ws_elif", "Afişleri kütüphaneye as", "dusuk", null, 1, at(2 * DAY), "done", null);
}
