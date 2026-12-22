import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WAMessage } from "@whiskeysockets/baileys";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ww-chats-"));
process.env.NODE_ENV = "test";
process.env.WW_AI_DISABLED = "1";
process.env.WW_HIDE_DEMO = "1";
process.env.WW_DB_PATH = path.join(dir, "test.db");
const { db } = await import("../db.js");
const { ChatDirectory } = await import("../chats.js");
const { whatsappBridge } = await import("../whatsapp.js");
after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const MERT = "905550000001@s.whatsapp.net";
const MERT_LID = "111@lid";
const AYSE = "905550000002@s.whatsapp.net";
const bridge = whatsappBridge as unknown as {
  directory: InstanceType<typeof ChatDirectory>;
  handleIncomingMessage(m: WAMessage): Promise<void>;
};
let n = 0;
const message = (remoteJid: string, text: string, extra: Partial<WAMessage["key"]> = {}) =>
  ({
    key: { remoteJid, id: `ID${++n}`, fromMe: false, ...extra },
    pushName: "Profil Adı",
    messageTimestamp: 1_766_390_400 + n,
    message: { conversation: text },
  }) as WAMessage;
const count = (table: string) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);

test("Aynı kişinin numarası ve gizli kimliği tek satırda toplanır", () => {
  const d = new ChatDirectory();
  d.seen(MERT_LID, 5000, "Mertcan");
  d.contact({ id: MERT, lid: MERT_LID, name: "Mert IT" });
  d.contact({ id: AYSE });
  d.contact({ id: "status@broadcast", name: "Durum" });
  d.seen("120363@g.us", 9000);
  assert.deepEqual(d.list().map((c) => [c.jid, c.name, c.kind]), [[MERT, "Mert IT", "person"]]);
  assert.equal(d.list()[0]!.lastAt, "1970-01-01T00:00:05.000Z");
  assert.deepEqual(d.aliases(MERT), [MERT, MERT_LID]);
});

test("Yazan kişi kendiliğinden eklenir, iki kimlikle de aynı sohbete düşer; eklenmeyen grup yazılmaz", async () => {
  bridge.directory.contact({ id: MERT, name: "Mert IT" });
  await bridge.handleIncomingMessage(message("120363@g.us", "seçilmeyen grup"));
  await bridge.handleIncomingMessage(message(AYSE, "")); // tepki gibi yazısız olaylar sohbet açmaz
  assert.deepEqual([count("workspaces"), count("messages"), count("filtered_chat_logs")], [0, 0, 0]);

  const first = message(MERT, "Sunucu bilgisi lazım");
  await bridge.handleIncomingMessage(first);
  const id = whatsappBridge.follow(MERT);
  await bridge.handleIncomingMessage(first);
  await bridge.handleIncomingMessage(message(MERT_LID, "Bir de alan adı", { remoteJidAlt: MERT }));
  await bridge.handleIncomingMessage(message(MERT_LID, "Yolladım", { fromMe: true }));
  await bridge.handleIncomingMessage(message("status@broadcast", "durum"));
  const rows = db.prepare("SELECT workspace_id, sender_name, direction, body FROM messages ORDER BY sent_at").all();
  assert.deepEqual(rows.map((r) => [r.workspace_id, r.sender_name === "Mert IT", r.direction, r.body]), [
    [id, true, "inbound", "Sunucu bilgisi lazım"],
    [id, true, "inbound", "Bir de alan adı"],
    [id, false, "outbound", "Yolladım"],
  ]);
  assert.equal(count("workspaces"), 1);
  assert.equal(count("filtered_chat_logs"), 0);
  assert.equal(Number(db.prepare("SELECT unread_count AS n FROM workspaces").get()!.n), 0, "telefondan cevap verince okunmuş sayılır");
});

test("Listede olmayan sohbet seçilemez", () => {
  assert.throws(() => whatsappBridge.follow("905559999999@s.whatsapp.net"), /listede bulunamadı/);
});

test("Sohbet listesinde son mesajı kimin yazdığı belli olur", async () => {
  const { listWorkspaces } = await import("../db.js");
  const add = (id: string, jid: string, direction: string, sentAt: string, body: string) => {
    db.prepare(`INSERT OR IGNORE INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
      VALUES (?, ?, ?, '=', ?, '', '#000', 'active', 0, ?)`).run(id, id, jid, id, sentAt);
    db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at) VALUES (?, ?, 'Elif', ?, ?, 0, ?)")
      .run(`${id}-${sentAt}`, id, direction, body, sentAt);
  };
  const preview = (id: string) => listWorkspaces().find((w) => w.id === id)!.lastMessagePreview;
  add("p1", "905550000009@s.whatsapp.net", "inbound", "2026-01-01T10:00:00.000Z", "Geliyor musun?");
  assert.equal(preview("p1"), "Geliyor musun?");
  add("p1", "905550000009@s.whatsapp.net", "outbound", "2026-01-01T10:01:00.000Z", "Geliyorum");
  assert.equal(preview("p1"), "Sen: Geliyorum");
  add("g1", "120369@g.us", "inbound", "2026-01-01T10:00:00.000Z", "Toplantı kaçta?");
  assert.equal(preview("g1"), "Elif: Toplantı kaçta?");
});

test("Topluluk çatısı listede çift görünmez, grubun üye sayısı gelir", () => {
  const d = new ChatDirectory();
  d.group("1@g.us", "Sınıf");
  d.community("1@g.us");
  d.group("1@g.us", "Sınıf"); // ad değişikliği olayı geri getirmesin
  d.group("2@g.us", "Sınıf", 48);
  assert.deepEqual(d.list().map((c) => [c.jid, c.members]), [["2@g.us", 48]]);
});

test("Kişinin adı değişince eski ve yeni mesajları aynı kişi olarak kalır", async () => {
  const { labelChat } = await import("../company.js");
  const NUR = "905550000077@s.whatsapp.net";
  bridge.directory.contact({ id: NUR, name: "Nur" });
  const id = whatsappBridge.follow(NUR);
  await bridge.handleIncomingMessage(message(NUR, "Merhaba"));
  assert.equal(labelChat(id, "Nur Hoca"), true);
  await bridge.handleIncomingMessage(message(NUR, "Yarın ders var mı?"));
  assert.equal(whatsappBridge.follow(NUR), id, "yeniden eklenince ikinci sohbet açılmaz");
  const names = () => db.prepare("SELECT DISTINCT sender_name AS s FROM messages WHERE workspace_id = ?").all(id).map((r) => r.s);
  assert.deepEqual(names(), ["Nur Hoca"]);
  labelChat(id, "");
  assert.deepEqual(names(), ["Nur"]);
});

test("Yazısı olmayan mesajlar da iz bırakır, tepkiler bırakmaz", async () => {
  const { extractMessageText } = await import("../whatsapp.js");
  const text = (m: object) => extractMessageText({ key: {}, message: m } as WAMessage);
  assert.equal(text({ stickerMessage: {} }), "[Çıkartma]");
  assert.equal(text({ locationMessage: {} }), "[Konum]");
  assert.equal(text({ contactMessage: { displayName: "Elif" } }), "[Kişi kartı] Elif");
  assert.equal(text({ pollCreationMessageV3: { name: "Hangi gün?" } }), "[Anket] Hangi gün?");
  assert.equal(text({ ephemeralMessage: { message: { stickerMessage: {} } } }), "[Çıkartma]");
  assert.equal(text({ reactionMessage: { text: "👍" } }), "");
});

test("Takip edilmeyen kişi geri gelmez, elle eklenince gelir", async () => {
  const CAN = "905550000088@s.whatsapp.net";
  const CAN_LID = "888@lid";
  const chats = () => db.prepare("SELECT id FROM workspaces WHERE whatsapp_jid = ?").all(CAN).map((r) => String(r.id));
  await bridge.handleIncomingMessage(message(CAN_LID, "Selam", { remoteJidAlt: CAN }));
  assert.equal(chats().length, 1);
  db.prepare("DELETE FROM workspaces WHERE id = ?").run(chats()[0]!);
  whatsappBridge.ignore(CAN);
  await bridge.handleIncomingMessage(message(CAN, "Orada mısın?"));
  await bridge.handleIncomingMessage(message(CAN_LID, "Alo?", { remoteJidAlt: CAN }));
  assert.deepEqual(chats(), []);
  const id = whatsappBridge.follow(CAN);
  await bridge.handleIncomingMessage(message(CAN, "Geldin mi?"));
  assert.deepEqual(db.prepare("SELECT body FROM messages WHERE workspace_id = ?").all(id).map((r) => r.body), ["Geldin mi?"]);
});
