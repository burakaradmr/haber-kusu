import { createHash } from "node:crypto";
import { db } from "./db.js";
import type { ExportRow } from "../shared/chat-export.js";

export function saveArchive(
  workspace: string,
  rows: (ExportRow & { out: boolean; id?: string })[],
) {
  // Export timestamps often have only minute precision. Count identical occurrences
  // so that importing the same file twice is idempotent.
  const signature = (time: string, name: string, body: string) =>
    JSON.stringify([time.slice(0, 16), name, body]);
  const existing = new Map<string, number>(),
    seen = new Map<string, number>();
  for (const m of db
    .prepare(
      "SELECT sent_at,sender_name,body,direction FROM messages WHERE workspace_id=?",
    )
    .all(workspace)) {
    const k = signature(
      String(m.sent_at),
      m.direction === "outbound" ? "" : String(m.sender_name),
      String(m.body),
    );
    existing.set(k, (existing.get(k) || 0) + 1);
  }
  const insert = db.prepare(
    "INSERT OR IGNORE INTO messages(id,workspace_id,sender_name,direction,body,ai_generated,sent_at,archived) VALUES(?,?,?,?,?,0,?,1)",
  );
  let count = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of rows) {
      const k = signature(row.time, row.out ? "" : row.sender, row.body);
      const n = (seen.get(k) || 0) + 1;
      seen.set(k, n);
      if (!row.id && n <= (existing.get(k) || 0)) continue;
      const id =
        row.id ||
        "archive_" +
          createHash("sha256")
            .update(JSON.stringify([workspace, k, n]))
            .digest("hex");
      count += Number(
        insert.run(
          id,
          workspace,
          row.sender,
          row.out ? "outbound" : "inbound",
          row.body,
          row.time,
        ).changes,
      );
    }
    db.exec("COMMIT");
    return count;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

import { isRealMessage, type WAMessage } from "@whiskeysockets/baileys";
import { messageId } from "./history.js";

export function rememberAnchor(id: string, msg: WAMessage) {
  const stamp = Number(msg.messageTimestamp) * 1000;
  if (!msg.key.id || !stamp || !Number.isSafeInteger(stamp)) return;
  db.prepare(
    `INSERT INTO history_cursor(workspace_id,anchor,stamp) VALUES(?,?,?)
    ON CONFLICT(workspace_id) DO UPDATE SET anchor=excluded.anchor,stamp=excluded.stamp
    WHERE stamp IS NULL OR stamp>excluded.stamp`,
  ).run(id, JSON.stringify(msg.key), stamp);
}

export function storeRequestedPage(
  id: string,
  jid: string,
  messages: WAMessage[],
  text: (m: WAMessage) => string,
  /** Bire bir sohbette karşı tarafın adı; mesajlar numara veya @lid ile gelebilir. */
  person?: string,
) {
  const rows = messages.filter(
    (m) =>
      (person !== undefined || m.key.remoteJid === jid) &&
      m.key.id &&
      m.messageTimestamp &&
      isRealMessage(m),
  );
  if (!rows.length) return 0;
  const added = saveArchive(
    id,
    rows.map((m) => ({
      id: messageId(jid, m.key.id!),
      out: !!m.key.fromMe,
      sender: m.key.fromMe
        ? "Biz"
        : person ||
          m.pushName?.trim() ||
          m.key.participant?.split("@")[0] ||
          "Grup üyesi",
      body: text(m).trim() || "[Ek]",
      time: new Date(Number(m.messageTimestamp) * 1000).toISOString(),
    })),
  );
  rememberAnchor(
    id,
    rows.reduce((a, b) =>
      Number(a.messageTimestamp) < Number(b.messageTimestamp) ? a : b,
    ),
  );
  db.prepare("UPDATE history_cursor SET requested=0 WHERE workspace_id=?").run(
    id,
  );
  return added;
}
