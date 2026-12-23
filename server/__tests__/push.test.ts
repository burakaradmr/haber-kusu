import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ww-push-"));
process.env.NODE_ENV = "test";
process.env.WW_AI_DISABLED = "1";
process.env.WW_HIDE_DEMO = "1";
process.env.WW_DB_PATH = path.join(dir, "test.db");
process.env.WW_SECURE_URL = "https://ornek.test";
const { db, updateSettings } = await import("../db.js");
const { linkLost, linkOk, noticeFor, notifyMessage, payload, setSender } = await import("../push.js");
const { app } = await import("../index.js");
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/push`;
after(() => { setSender(null); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const sent: { endpoint: string; body: string }[] = [];
setSender(async (d, body) => { sent.push({ endpoint: d.endpoint, body }); });
const call = async (method: string, url: string, body?: object) => {
  const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() as any };
};
const settle = () => new Promise((r) => setTimeout(r, 20));
const device = (n: number, host = "fcm.googleapis.com") => ({
  endpoint: `https://${host}/fcm/send/cihaz${n}`, expirationTime: null, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) }, origin: "https://ornek.test/yol",
});

// Her deneme kendi sohbetiyle: peş peşe gelen mesaj kuralı öncekinden etkilenmesin.
let n = 0;
function chat({ star = false, folder = "", group = false } = {}): string {
  const id = `ws_p${++n}`;
  db.prepare("INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, important, created_at) VALUES (?, ?, ?, '@', ?, ?, ?)")
    .run(id, id, `${id}@${group ? "g.us" : "s.whatsapp.net"}`, `Ada ${n}`, Number(star), new Date().toISOString());
  if (folder) db.prepare("INSERT INTO company_chats (workspace_id, company_id, kind) VALUES (?, ?, 'person')").run(id, folder);
  return id;
}
db.prepare("INSERT INTO companies (id, name, created_at) VALUES ('co_1', 'Abc', '2026-12-22T10:00:00Z')").run();
const now = () => new Date().toISOString();
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
beforeEach(() => { sent.length = 0; db.exec("DELETE FROM push_devices; DELETE FROM push_rules"); });

test("Only starred chats and important news notify until the user asks for more", async () => {
  assert.equal(noticeFor(chat(), "Ada", "naber", now()), null);
  assert.equal(noticeFor(chat({ folder: "co_1" }), "Ada", "naber", now()), null);
  assert.equal(noticeFor(chat({ star: true }), "Ada", "naber", now())?.body, "naber");
  const news = noticeFor(chat(), "Ada", "Ahmet abiyi kaybettik", now());
  assert.match(news!.title, /^Ada \d+ · önemli olabilir$/);

  assert.equal((await call("PUT", "/rules", { key: "folder:co_1", on: true })).status, 200);
  const inFolder = noticeFor(chat({ folder: "co_1", group: true }), "Ece", "[Görsel] tahta", now());
  assert.match(inFolder!.title, /^Abc - Ada/);
  assert.equal(inFolder!.body, "Ece: Fotoğraf: tahta");
  assert.equal(noticeFor(chat(), "Ada", "naber", now()), null, "klasör açılınca öbürleri açılmaz");

  await call("PUT", "/rules", { key: "rest", on: true });
  assert.ok(noticeFor(chat(), "Ada", "naber", now()));
  await call("PUT", "/rules", { key: "star", on: false });
  assert.equal(noticeFor(chat({ star: true }), "Ada", "naber", now()), null, "'diğer herkes' yıldızlıyı kapsamaz");
  assert.equal((await call("PUT", "/rules", { key: "folder:yok", on: true })).status, 400);
});

test("Work news stays silent until the user turns it on", async () => {
  assert.equal(noticeFor(chat(), "Ada", "toplantı yarın 10'a alındı", now()), null);
  assert.equal((await call("PUT", "/rules", { key: "work", on: true })).status, 200);
  assert.match(noticeFor(chat(), "Ada", "toplantı yarın 10'a alındı", now())!.title, /önemli olabilir$/);
  assert.equal(noticeFor(chat(), "Ada", "toplantı notlarını attım", now()), null);
});

test("Old messages and a conversation in progress stay quiet, a burst rings once", () => {
  const id = chat({ star: true });
  assert.equal(noticeFor(id, "Ada", "naber", ago(2 * 3600_000)), null);
  const t = Date.now();
  const at = new Date(t).toISOString();
  assert.equal(noticeFor(id, "Ada", "bir", at, t)!.loud, true);
  assert.equal(noticeFor(id, "Ada", "iki", at, t + 5_000)!.loud, false);
  assert.equal(noticeFor(id, "Ada", "dedem vefat etti", at, t + 6_000)!.loud, true, "önemli haber her zaman öter");
  assert.equal(noticeFor(id, "Ada", "üç", at, t + 70_000)!.loud, true);
  db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES ('o1', ?, 'Ben', 'outbound', 'geliyorum', ?)").run(id, at);
  assert.equal(noticeFor(id, "Ada", "tamam", at, t + 90_000), null, "az önce yazdıysa zaten sohbettedir");
  assert.ok(noticeFor(id, "Ada", "neredesin", at, t + 200_000));
});

test("Devices register only with real browser push services and can be removed", async () => {
  const first = await call("GET", "");
  assert.equal(first.body.secureUrl, "https://ornek.test");
  assert.match(first.body.key, /^[\w-]{87}$/);
  assert.equal((await call("GET", "")).body.key, first.body.key, "anahtar değişirse telefonlar bildirim alamaz");
  assert.ok(!JSON.stringify(first.body).includes(String(db.prepare("SELECT private_key FROM push_keys").get()!.private_key)));

  for (const host of ["127.0.0.1", "ornek.test", "fcm.googleapis.com.ornek.test", "kotugoogleapis.com", "fcm.googleapis.com:8443"])
    assert.equal((await call("PUT", "/device", device(1, host))).status, 400, host);
  for (const host of ["fcm.googleapis.com", "web.push.apple.com", "updates.push.services.mozilla.com", "wns2-am3p.notify.windows.com"])
    assert.equal((await call("PUT", "/device", device(1, host))).status, 200, host);
  assert.equal((await call("PUT", "/device", device(1))).status, 200, "aynı cihaz ikinci kez eklenmez");
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM push_devices").get()!.c, 4);
  assert.equal((await call("DELETE", "/device", { endpoint: device(1).endpoint })).body.removed, 1);
  assert.equal((await call("POST", "/test", { endpoint: device(1).endpoint })).status, 404);
});

test("A stored message reaches every device, and a device that is gone is dropped", async () => {
  await call("PUT", "/device", device(1));
  await call("PUT", "/device", device(2));
  const id = chat({ star: true });
  notifyMessage(id, "Ada", "naber", now());
  await settle();
  assert.equal(sent.length, 2);
  const { web_push, notification } = JSON.parse(sent[0]!.body);
  assert.deepEqual([web_push, notification.navigate, notification.tag], [8030, `https://ornek.test/?workspace=${id}`, id]);

  setSender(async (d) => { if (d.endpoint.endsWith("1")) throw Object.assign(new Error("gitti"), { statusCode: 410 }); throw Object.assign(new Error("yoğun"), { statusCode: 500 }); });
  notifyMessage(chat({ star: true }), "Ada", "naber", now());
  await settle();
  assert.deepEqual(db.prepare("SELECT endpoint FROM push_devices").all().map((r) => r.endpoint), [device(2).endpoint], "yalnız kapanan cihaz silinir");
  assert.equal((await call("POST", "/test", { endpoint: device(2).endpoint })).status, 502);
  setSender(async (d, body) => { sent.push({ endpoint: d.endpoint, body }); });
});

test("Long messages fit what push services accept", () => {
  const notice = noticeFor(chat({ star: true }), "Ada", "ş😀".repeat(3000), now())!;
  assert.ok(Buffer.byteLength(payload(notice, "https://ornek.test")) < 3000);
});

test("A lost WhatsApp link tells the user, a short drop does not", async (t) => {
  await call("PUT", "/device", device(1));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  linkLost();
  t.mock.timers.tick(5 * 60_000);
  linkOk();
  t.mock.timers.tick(20 * 60_000);
  assert.equal(sent.length, 0);
  linkLost();
  t.mock.timers.tick(5 * 60_000);
  linkLost();
  t.mock.timers.tick(5 * 60_000);
  assert.equal(sent.length, 1, "her yeniden denemede süre baştan başlamaz");
  linkLost(true);
  assert.equal(sent.length, 2);
  assert.match(sent[1]!.body, /bağlantısı koptu/);
});

test("Messages arriving through the app's own door notify too", async () => {
  updateSettings({ prefixes: ["ABC"] });
  await call("PUT", "/device", device(1));
  const res = await fetch(base.replace("/push", "/whatsapp/ingest"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatName: "ABC - Ada", senderName: "Ada", body: "dedem vefat etti" }) });
  assert.equal((await res.json() as any).accepted, true);
  await settle();
  assert.equal(sent.length, 1);
});

test("A real WhatsApp message notifies once, the user's own message never does", async () => {
  const { whatsappBridge } = await import("../whatsapp.js");
  const bridge = whatsappBridge as unknown as { handleIncomingMessage(m: unknown): Promise<void> };
  const jid = "905550000009@s.whatsapp.net";
  const wa = (id: string, conversation: string, fromMe = false) =>
    ({ key: { remoteJid: jid, id, fromMe }, pushName: "Ada", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation } });
  await call("PUT", "/device", device(1));
  await bridge.handleIncomingMessage(wa("w1", "naber"));
  await settle();
  assert.equal(sent.length, 0, "yıldızsız kişi");
  db.prepare("UPDATE workspaces SET important = 1 WHERE whatsapp_jid = ?").run(jid);
  await bridge.handleIncomingMessage(wa("w2", "bakar mısın"));
  await bridge.handleIncomingMessage(wa("w2", "bakar mısın"));
  await settle();
  assert.equal(sent.length, 1);
  await bridge.handleIncomingMessage(wa("w3", "dedem vefat etti", true));
  await settle();
  assert.equal(sent.length, 1);
});
