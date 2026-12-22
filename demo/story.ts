import { db, newId } from "../server/db";
import { noticeFor, type Notice } from "../server/push";

/** Sayfa açıkken gelen mesajlar: arkadaşınki sessiz listeye düşer, yıldızlı kişininki haber verir. */
const LINES: [after: number, chat: string, who: string, body: string][] = [
  [9_000, "ws_kaan", "Kaan", "kanka orda mısın"],
  [16_000, "ws_annem", "Annem", "Bir de ekmek al olur mu"],
];

export function play(show: (n: Notice) => void): () => void {
  const timers = LINES.map(([after, chat, who, body]) => setTimeout(() => {
    if (!db.prepare("SELECT 1 FROM workspaces WHERE id = ?").get(chat)) return;
    const at = new Date().toISOString();
    db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES (?, ?, ?, 'inbound', ?, ?)").run(newId("msg"), chat, who, body, at);
    db.prepare("UPDATE workspaces SET unread_count = unread_count + 1 WHERE id = ?").run(chat);
    const notice = noticeFor(chat, who, body, at);
    if (notice) show(notice);
    // Uygulama öne gelince kendini tazeler; burada da aynı yoldan tazelenir.
    document.dispatchEvent(new Event("visibilitychange"));
  }, after));
  return () => timers.forEach(clearTimeout);
}
