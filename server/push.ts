import { Router } from "express";
import * as webpush from "web-push";
import { z } from "zod";
import { isBigNews, isWorkNews } from "../shared/asks.js";
import { readable } from "../shared/media.js";
import { inFolder } from "../shared/names.js";
import type { PushRule, PushState } from "../shared/types.js";
import { db } from "./db.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS push_keys (id INTEGER PRIMARY KEY CHECK (id = 1), public_key TEXT NOT NULL, private_key TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS push_devices (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, origin TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS push_rules (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
`);

/** Bundan eski mesaj için haber verilmez: bağlantı yenilenince geçmiş, telefona yağmasın. */
const FRESH = 60 * 60_000;
/** Kullanıcı az önce yazdıysa zaten o sohbettedir. */
const TALKING = 2 * 60_000;
/** Peş peşe gelen mesajlar tek kez öter, sonrakiler bildirimi sessizce yeniler. */
const BURST = 60_000;
const LOST = 10 * 60_000;

interface Device { endpoint: string; p256dh: string; auth: string; origin: string }
export interface Notice { title: string; body: string; path: string; tag: string; loud: boolean }

function keys(): { publicKey: string; privateKey: string } {
  const row = db.prepare("SELECT public_key, private_key FROM push_keys WHERE id = 1").get();
  if (row) return { publicKey: String(row.public_key), privateKey: String(row.private_key) };
  const made = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO push_keys (id, public_key, private_key) VALUES (1, ?, ?)").run(made.publicKey, made.privateKey);
  return made;
}

/** Üst düzeydeki `web_push`, iPhone'un bildirimi uygulamayı uyandırmadan göstermesini sağlar. */
export function payload(n: Notice, origin: string): string {
  return JSON.stringify({
    web_push: 8030,
    notification: { title: n.title, body: n.body, navigate: origin + n.path, tag: n.tag, lang: "tr", renotify: n.loud },
  });
}

type Send = (device: Device, body: string) => Promise<unknown>;
const viaBrowser: Send = (d, body) =>
  webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, body, {
    TTL: 24 * 3600,
    urgency: "high",
    timeout: 10_000,
    vapidDetails: { subject: process.env.WW_PUSH_CONTACT || "mailto:push@example.com", ...keys() },
  });
let send = viaBrowser;
/** Testler gerçek bildirim göndermesin. */
export const setSender = (fake: Send | null) => { send = fake ?? viaBrowser; };

const devices = () => db.prepare("SELECT endpoint, p256dh, auth, origin FROM push_devices").all() as unknown as Device[];
const forget = (endpoint: string) => Number(db.prepare("DELETE FROM push_devices WHERE endpoint = ?").run(endpoint).changes);

async function deliver(n: Notice, to = devices()): Promise<number> {
  const sent = await Promise.all(to.map(async (d) => {
    try {
      await send(d, payload(n, d.origin));
      return 1;
    } catch (err) {
      const code = (err as { statusCode?: number } | null)?.statusCode;
      // Uygulama silinmiş ya da izin geri alınmış.
      if (code === 404 || code === 410) forget(d.endpoint);
      else console.warn(`Bildirim gönderilemedi (${code ?? "ağ"})`);
      return 0;
    }
  }));
  return sent.reduce<number>((a, b) => a + b, 0);
}

export function rules(): PushRule[] {
  const saved = new Map(db.prepare("SELECT key, enabled FROM push_rules").all().map((r) => [String(r.key), Boolean(r.enabled)]));
  const folders = db.prepare("SELECT id, name FROM companies ORDER BY created_at, rowid").all();
  const all: PushRule[] = [
    { key: "star", kind: "star", name: "Yıldızlılar", on: true },
    { key: "news", kind: "news", name: "Önemli haberler", on: true },
    // Listede yine öne çıkar; gece telefonu öttürmesin diye bildirimi kullanıcı açar.
    { key: "work", kind: "work", name: "İş ve okul haberleri", on: false },
    ...folders.map((f): PushRule => ({ key: `folder:${f.id}`, kind: "folder", name: String(f.name), on: false })),
    { key: "rest", kind: "rest", name: "Diğer herkes", on: false },
  ];
  return all.map((r) => ({ ...r, on: saved.get(r.key) ?? r.on }));
}

const lastLoud = new Map<string, number>();

/** Yeni gelen mesaj için haber verilecekse bildirimi, verilmeyecekse null döndürür. */
export function noticeFor(chatId: string, sender: string, body: string, sentAt: string, now = Date.now()): Notice | null {
  if (now - Date.parse(sentAt) > FRESH) return null;
  const chat = db.prepare(`SELECT w.client_name, w.whatsapp_jid, w.important, co.id AS folder_id, co.name AS folder FROM workspaces w
    LEFT JOIN company_chats c ON c.workspace_id = w.id LEFT JOIN companies co ON co.id = c.company_id WHERE w.id = ?`).get(chatId);
  if (!chat) return null;
  const on = new Set(rules().filter((r) => r.on).map((r) => r.key));
  const chosen = chat.important ? on.has("star") : false;
  const inChosenFolder = !!chat.folder_id && on.has(`folder:${chat.folder_id}`);
  const other = on.has("rest") && !chat.important && !chat.folder_id;
  const news = on.has("news") && isBigNews(body);
  const work = on.has("work") && isWorkNews(body);
  if (!chosen && !inChosenFolder && !other && !news && !work) return null;
  const mine = db.prepare("SELECT MAX(sent_at) AS at FROM messages WHERE workspace_id = ? AND direction = 'outbound'").get(chatId)?.at;
  if (mine && now - Date.parse(String(mine)) < TALKING) return null;

  const name = inFolder(String(chat.client_name), chat.folder ? String(chat.folder) : undefined);
  const group = String(chat.whatsapp_jid ?? "").endsWith("@g.us");
  const text = readable(body);
  const loud = news || now - (lastLoud.get(chatId) ?? 0) > BURST;
  if (loud) lastLoud.set(chatId, now);
  return {
    title: news || work ? `${name} · önemli olabilir` : name,
    // Uzun mesajın tamamı telefona sığmaz, bildirim servisleri de 4 KB'den büyüğünü almaz.
    body: (group ? `${sender}: ${text}` : text).slice(0, 300),
    path: `/?workspace=${chatId}`,
    tag: chatId,
    loud,
  };
}

/** Mesaj kaydedildikten sonra çağrılır; bildirim hatası mesajın alınmasını etkilemez. */
export function notifyMessage(chatId: string, sender: string, body: string, sentAt: string): void {
  try {
    if (!db.prepare("SELECT 1 FROM push_devices LIMIT 1").get()) return;
    const n = noticeFor(chatId, sender, body, sentAt);
    if (n) void deliver(n);
  } catch (err) {
    console.warn("Bildirim hazırlanamadı:", err instanceof Error ? err.message : err);
  }
}

let lostTimer: NodeJS.Timeout | null = null;
const lostNotice: Notice = {
  title: "WhatsApp bağlantısı koptu",
  body: "Yeni mesajlar gelmiyor, bildirim de alamazsın. Yeniden bağlamak için dokun.",
  path: "/?view=settings", tag: "baglanti", loud: true,
};
/** Bağlantı koparsa uygulama sessizce susmasın. Kısa kopmalar kendiliğinden düzelir, onlar için beklenir. */
export function linkLost(now = false): void {
  if (now) { linkOk(); void deliver(lostNotice); return; }
  if (lostTimer) return;
  lostTimer = setTimeout(() => void deliver(lostNotice), LOST);
  lostTimer.unref();
}
export function linkOk(): void {
  if (lostTimer) clearTimeout(lostTimer);
  lostTimer = null;
}

// Sunucu yalnız tarayıcıların kendi bildirim servislerine istek atar.
const SERVICES = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
const deviceSchema = z.object({
  endpoint: z.url().max(2000).refine((u) => { const { protocol, hostname, port } = new URL(u); return protocol === "https:" && !port && SERVICES.test(hostname); }),
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,40}=*$/) }),
  origin: z.url().max(200).refine((u) => /^https?:$/.test(new URL(u).protocol)).transform((u) => new URL(u).origin),
});
const endpointSchema = z.object({ endpoint: z.string().max(2000) });

export const pushRoutes = Router();
const state = (): PushState => ({ key: keys().publicKey, rules: rules(), secureUrl: process.env.WW_SECURE_URL || null });

pushRoutes.get("/", (_req, res) => void res.json(state()));

pushRoutes.put("/device", (req, res) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: "Bu tarayıcının bildirim adresi tanınmadı." });
  const { endpoint, keys: k, origin } = parsed.data;
  db.prepare(`INSERT INTO push_devices (endpoint, p256dh, auth, origin, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, origin = excluded.origin`)
    .run(endpoint, k.p256dh, k.auth, origin, new Date().toISOString());
  res.json({ ok: true });
});

pushRoutes.delete("/device", (req, res) => {
  const parsed = endpointSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: "Geçersiz cihaz." });
  res.json({ removed: forget(parsed.data.endpoint) });
});

pushRoutes.put("/rules", (req, res) => {
  const parsed = z.object({ key: z.string().max(100), on: z.boolean() }).safeParse(req.body);
  if (!parsed.success || !rules().some((r) => r.key === parsed.data.key)) return void res.status(400).json({ error: "Geçersiz seçim." });
  db.prepare("INSERT INTO push_rules (key, enabled) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET enabled = excluded.enabled").run(parsed.data.key, Number(parsed.data.on));
  res.json(state());
});

pushRoutes.post("/test", async (req, res) => {
  const parsed = endpointSchema.safeParse(req.body);
  const device = parsed.success && devices().find((d) => d.endpoint === parsed.data.endpoint);
  if (!device) return void res.status(404).json({ error: "Bu cihazda bildirim açık değil." });
  const sent = await deliver({ title: "Bildirimler çalışıyor", body: "Önemli biri yazınca böyle haber vereceğiz.", path: "/", tag: "deneme", loud: true }, [device]);
  if (!sent) return void res.status(502).json({ error: "Bildirim gönderilemedi. Kapatıp yeniden aç." });
  res.json({ ok: true });
});
