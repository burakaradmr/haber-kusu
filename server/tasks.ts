import { mediaLabel, readable } from "../shared/media.js";
import type { TaskItem } from "../shared/types.js";
import { db, toTodo } from "./db.js";

const cols = db.prepare("PRAGMA table_info(todos)").all().map((c) => String(c.name));
if (!cols.includes("status")) {
  db.exec("ALTER TABLE todos ADD COLUMN status TEXT NOT NULL DEFAULT 'open'");
  db.exec("UPDATE todos SET status = 'done' WHERE completed = 1");
}
if (!cols.includes("message_id")) {
  db.exec("ALTER TABLE todos ADD COLUMN message_id TEXT");
  // Eskiden mesajın kimliği açıklamanın sonunda duruyordu: "Kaynak: Ada · tarih · kimlik".
  db.exec(`UPDATE todos SET message_id = (SELECT m.id FROM messages m WHERE m.workspace_id = todos.workspace_id
    AND todos.details LIKE 'Kaynak: %' AND substr(todos.details, -length(m.id) - 3) = ' · ' || m.id)`);
}

/** Bütün sohbetlerin yapılacakları, hangi mesajdan açıldıysa o mesajla birlikte. */
export const listTasks = (): TaskItem[] =>
  db.prepare(`SELECT t.*, m.sender_name, m.direction, m.body FROM todos t
    LEFT JOIN messages m ON m.id = t.message_id AND m.workspace_id = t.workspace_id
    ORDER BY t.created_at DESC, t.rowid DESC`).all().map((t) => ({
    ...toTodo(t),
    quote: t.body == null ? null : { who: String(t.sender_name), mine: t.direction === "outbound", text: mediaLabel(String(t.body)) ? readable(String(t.body)) : String(t.body) },
  }));
