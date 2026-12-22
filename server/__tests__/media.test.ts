import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { WAMessage } from "@whiskeysockets/baileys";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ww-media-"));
process.env.NODE_ENV = "test";
process.env.WW_AI_DISABLED = "1";
process.env.WW_HIDE_DEMO = "1";
process.env.WW_DB_PATH = path.join(dir, "test.db");
const { app } = await import("../index.js");
const { db, UPLOADS_DIR } = await import("../db.js");
const { mediaInfo, saveMedia } = await import("../media.js");
const { mediaLabel, readable } = await import("../../shared/media.js");
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const AT = "2026-12-22T19:17:00.000Z";
const made = path.join(UPLOADS_DIR, "ws_m");
after(() => {
  server.close();
  db.close();
  fs.rmSync(made, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});

db.prepare("INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, created_at) VALUES ('ws_m', 'Ada', '1@s.whatsapp.net', '@', 'Ada', ?)").run(AT);
const wa = (message: object, key: object = {}) => ({ key: { id: "x", remoteJid: "1@s.whatsapp.net", ...key }, message }) as unknown as WAMessage;
const put = (id: string, body: string) => db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES (?, 'ws_m', 'Ada', 'inbound', ?, ?)").run(id, body, AT);
const save = (id: string, message: object, data = "veri") => saveMedia(wa(message), "ws_m", id, "Ada", AT, async () => Buffer.from(data));
const files = async () => ((await (await fetch(`${base}/workspaces/ws_m`)).json()) as any).workspace.files as any[];

test("A photo is stored once with its message and opens in the page", async () => {
  put("m1", "[Görsel] bak");
  const photo = { imageMessage: { mimetype: "image/jpeg", caption: "bak", width: 800, height: 600, fileLength: 4 } };
  assert.equal(await save("m1", photo), true);
  assert.equal(await save("m1", photo), false, "aynı mesaj iki kez inmez");
  const [f] = await files();
  assert.deepEqual([f.messageId, f.kind, f.width, f.height, f.source], ["m1", "image", 800, 600, "whatsapp"]);
  const res = await fetch(`${base}/files/${f.id}/view`);
  assert.deepEqual([res.status, res.headers.get("content-type"), res.headers.get("x-content-type-options"), await res.text()], [200, "image/jpeg", "nosniff", "veri"]);
  assert.equal((await fetch(`${base}/files/${f.id}/view`, { headers: { range: "bytes=0-1" } })).status, 206, "video ve ses ileri sarılabilir");
  assert.equal((await fetch(`${base}/files/${f.id}/download`)).status, 200);
  assert.equal(((await (await fetch(`${base}/workspaces/ws_m/activity`)).json()) as any).files, 1);
});

test("A document that could run code is only offered as a download", async () => {
  put("m2", "[Dosya] fatura.html");
  assert.equal(await save("m2", { documentMessage: { mimetype: "text/html", fileName: "../../fatura.html" } }, "<script>1</script>"), true);
  const f = (await files()).find((x) => x.messageId === "m2");
  assert.equal(f.originalName, "fatura.html");
  assert.equal((await fetch(`${base}/files/${f.id}/view`)).status, 404);
  assert.match((await fetch(`${base}/files/${f.id}/download`)).headers.get("content-disposition")!, /^attachment/);
});

test("View-once, oversized, failed and removed media leave no file behind", async () => {
  const image = { imageMessage: { mimetype: "image/jpeg" } };
  assert.ok(mediaInfo(wa(image)));
  assert.ok(mediaInfo(wa({ ephemeralMessage: { message: image } })));
  assert.equal(mediaInfo(wa({ viewOnceMessageV2: { message: image } })), null);
  assert.equal(mediaInfo(wa({ ephemeralMessage: { message: { viewOnceMessage: { message: image } } } })), null);
  assert.equal(mediaInfo(wa(image, { isViewOnce: true })), null);
  assert.equal(mediaInfo(wa({ imageMessage: { viewOnce: true } })), null);
  assert.equal(mediaInfo(wa({ conversation: "selam" })), null);
  put("m3", "[Video eki]");
  const before = fs.readdirSync(made).length;
  assert.equal(await save("m3", { videoMessage: { mimetype: "video/mp4", fileLength: 90 * 1024 * 1024 } }), false);
  assert.equal(await saveMedia(wa(image), "ws_m", "m3", "Ada", AT, async () => { throw new Error("410"); }), false);
  assert.equal(await save("silinmis", image), false);
  assert.equal(fs.readdirSync(made).length, before);
  assert.equal(await save("m3", { audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 7 } }), true, "hata sonrakini durdurmaz");
  assert.deepEqual((({ kind, mimeType, seconds }) => [kind, mimeType, seconds])((await files()).find((x) => x.messageId === "m3")), ["audio", "audio/ogg", 7]);
});

test("Labels read like words in lists", () => {
  assert.equal(readable("[Görsel eki]"), "Fotoğraf");
  assert.equal(readable("Sen: [Görsel] bak"), "Sen: Fotoğraf: bak");
  assert.equal(readable("Ece: [Sesli mesaj]"), "Ece: Sesli mesaj");
  for (const s of ["selam", "[1] madde", "saat: 5", "bak [Görsel eki]"]) assert.equal(readable(s), s);
  assert.deepEqual(mediaLabel("[Dosya] a.pdf"), { kind: "document", name: "Dosya", caption: "a.pdf" });
});

test("Photos and files of all chats are listed together, newest first, without voice and stickers", async () => {
  put("m4", "[Çıkartma]");
  await save("m4", { stickerMessage: { mimetype: "image/webp" } });
  db.prepare("INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, created_at) VALUES ('ws_m5', 'Sınıf', '5@g.us', '=', 'Sınıf', ?)").run(AT);
  db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES ('m5', 'ws_m5', 'Ben', 'outbound', '[Görsel] tahta', ?)").run("2026-12-23T08:00:00.000Z");
  assert.equal(await saveMedia(wa({ imageMessage: { mimetype: "image/png" } }), "ws_m5", "m5", "Ben", "2026-12-23T08:00:00.000Z", async () => Buffer.from("x")), true);
  after(() => fs.rmSync(path.join(UPLOADS_DIR, "ws_m5"), { recursive: true, force: true }));
  const { files: all } = (await (await fetch(`${base}/media`)).json()) as any;
  assert.deepEqual(all.map((f: any) => [f.workspaceId, f.messageId, f.kind, f.caption, f.mine]), [
    ["ws_m5", "m5", "image", "tahta", true],
    ["ws_m", "m2", "document", "fatura.html", false],
    ["ws_m", "m1", "image", "bak", false],
  ]);
  assert.ok(all.every((f: any) => !("stored_name" in f) && !("storedName" in f)), "diskteki ad dışarı çıkmaz");
});
