import fs from "node:fs";
import path from "node:path";
import { normalizeMessageContent, type WAMessage } from "@whiskeysockets/baileys";
import { mediaLabel, type MediaKind } from "../shared/media.js";
import type { MediaItem } from "../shared/types.js";
import { db, newId, toFile, UPLOADS_DIR } from "./db.js";

const fileCols = db.prepare("PRAGMA table_info(files)").all().map((c) => String(c.name));
for (const [name, type] of [["message_id", "TEXT"], ["kind", "TEXT"], ["width", "INTEGER"], ["height", "INTEGER"], ["seconds", "INTEGER"]])
  if (!fileCols.includes(name!)) db.exec(`ALTER TABLE files ADD COLUMN ${name} ${type}`);
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_files_message ON files(message_id) WHERE message_id IS NOT NULL");

const MAX_BYTES = 64 * 1024 * 1024;
const MIN_FREE = 2 * 1024 ** 3;

/** Tarayıcıda açılmasında sakınca olmayan türler. HTML ve SVG gibi çalışabilen içerik asla burada açılmaz. */
export const VIEWABLE: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/3gpp": "3gp", "video/webm": "webm",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/wav": "wav",
};

export interface MediaInfo {
  kind: MediaKind;
  mime: string;
  name: string;
  bytes: number;
  width: number | null;
  height: number | null;
  seconds: number | null;
}

/** Mesajdaki fotoğraf, video, ses, çıkartma veya dosya. Tek seferlik gönderilenler saklanmaz. */
export function mediaInfo(msg: WAMessage): MediaInfo | null {
  const raw = msg.message?.ephemeralMessage?.message ?? msg.message;
  if (!raw || (msg.key as { isViewOnce?: boolean }).isViewOnce || raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension) return null;
  const m = normalizeMessageContent(raw);
  if (!m) return null;
  const video = m.videoMessage ?? m.ptvMessage;
  const found = m.imageMessage ? (["image", m.imageMessage, "Fotoğraf"] as const)
    : video ? (["video", video, "Video"] as const)
    : m.audioMessage ? (["audio", m.audioMessage, "Sesli mesaj"] as const)
    : m.stickerMessage ? (["sticker", m.stickerMessage, "Çıkartma"] as const)
    : m.documentMessage ? (["document", m.documentMessage, m.documentMessage.fileName || "Dosya"] as const)
    : null;
  if (!found) return null;
  const [kind, media, label] = found;
  const extra = media as { width?: number | null; height?: number | null; seconds?: number | null; viewOnce?: boolean | null };
  if (extra.viewOnce) return null;
  const mime = (media.mimetype || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
  const name = kind === "document" ? path.basename(label.replaceAll("\\", "/")).replace(/[\u0000-\u001f"]/g, "").slice(0, 150) || "Dosya"
    : `${label}${VIEWABLE[mime] ? `.${VIEWABLE[mime]}` : ""}`;
  return { kind, mime, name, bytes: Number(media.fileLength ?? 0), width: extra.width || null, height: extra.height || null, seconds: extra.seconds || null };
}

/** Bütün sohbetlerdeki fotoğraf, video ve dosyalar, en yeni önce. Ses ve çıkartma sohbetin içinde kalır. */
export const listMedia = (): MediaItem[] =>
  db.prepare(`SELECT f.*, m.body, m.direction FROM files f LEFT JOIN messages m ON m.id = f.message_id
    WHERE COALESCE(f.kind, '') NOT IN ('audio', 'sticker') ORDER BY f.created_at DESC, f.rowid DESC`).all()
    .map((f) => ({ ...toFile(f), caption: mediaLabel(String(f.body ?? ""))?.caption ?? "", mine: f.direction === "outbound" }));

let queue: Promise<unknown> = Promise.resolve();

/** Sırayla indirir; mesajın kaydını bekletmez, indirilemezse mesaj etiketiyle kalır. */
export function saveMedia(msg: WAMessage, workspaceId: string, messageId: string, sender: string, sentAt: string, download: (msg: WAMessage) => Promise<Buffer>): Promise<boolean> {
  const info = mediaInfo(msg);
  if (!info || info.bytes > MAX_BYTES) return Promise.resolve(false);
  const job = queue.then(async () => {
    if (db.prepare("SELECT 1 FROM files WHERE message_id = ?").get(messageId)) return false;
    const disk = fs.statfsSync(UPLOADS_DIR);
    if (disk.bavail * disk.bsize < MIN_FREE) return false;
    const data = await download(msg);
    if (!data.length || data.length > MAX_BYTES) return false;
    // İndirme sürerken sohbet kaldırılmış olabilir.
    if (!db.prepare("SELECT 1 FROM messages WHERE id = ? AND workspace_id = ?").get(messageId, workspaceId)) return false;
    const dir = path.join(UPLOADS_DIR, workspaceId.replace(/[^a-zA-Z0-9_-]/g, ""));
    const stored = `${newId("wa")}.${VIEWABLE[info.mime] ?? "bin"}`;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, stored), data, { mode: 0o600 });
    try {
      db.prepare(`INSERT INTO files (id, workspace_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, source, note, created_at, message_id, kind, width, height, seconds)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'whatsapp', '', ?, ?, ?, ?, ?, ?)`)
        .run(newId("fil"), workspaceId, info.name, stored, info.mime, data.length, sender, sentAt, messageId, info.kind, info.width, info.height, info.seconds);
    } catch (err) {
      fs.rmSync(path.join(dir, stored), { force: true });
      throw err;
    }
    return true;
  }).catch(() => false);
  queue = job;
  return job;
}
