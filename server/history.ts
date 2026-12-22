import { createHash } from "node:crypto";
import {
  isRealMessage,
  shouldIncrementChatUnread,
  type WAMessage,
  type WASocket,
  type BaileysEventMap,
} from "@whiskeysockets/baileys";
import { db, getSettings } from "./db.js";
import { evaluateChatName } from "./filter.js";
import { syncDiscoveredGroups } from "./groups.js";

export function messageId(jid: string, id: string) {
  return (
    "msg_" +
    createHash("sha256")
      .update(JSON.stringify([jid, id]))
      .digest("hex")
  );
}

type Window = {
  target: number;
  seen: Set<string>;
  oldest?: WAMessage;
  requested?: string;
  name: string;
};
export class UnreadHistory {
  private windows = new Map<string, Window>();
  imported = 0;
  received = false;
  get missing() {
    let count = 0;
    for (const w of this.windows.values()) count += w.target - w.seen.size;
    return count;
  }

  async ingest(
    event: Pick<BaileysEventMap["messaging-history.set"], "chats" | "messages">,
    names: Map<string, string>,
    text: (m: WAMessage) => string,
    fetchOlder: WASocket["fetchMessageHistory"],
  ) {
    const settings = getSettings();
    const groups = new Map<string, WAMessage[]>();
    for (const m of event.messages) {
      const jid = m.key.remoteJid;
      if (!jid?.endsWith("@g.us") || !m.key.id || !m.messageTimestamp) continue;
      if (!groups.has(jid)) groups.set(jid, []);
      groups.get(jid)!.push(m);
    }
    for (const chat of event.chats) {
      const jid = chat.id;
      if (!jid?.endsWith("@g.us")) continue;
      this.received = true;
      const name =
        names.get(jid) || chat.name?.trim() || chat.displayName?.trim();
      if (name) names.set(jid, name);
      const target = Number(chat.unreadCount);
      if (
        !name ||
        !Number.isSafeInteger(target) ||
        target <= 0 ||
        target >= 2147483647 ||
        !evaluateChatName(name, settings).matched
      )
        continue;
      if (!this.windows.has(jid))
        this.windows.set(jid, { target, seen: new Set(), name });
    }
    const requests: Promise<unknown>[] = [];
    for (const [jid, messages] of groups) {
      const w = this.windows.get(jid);
      if (
        !w ||
        w.seen.size >= w.target ||
        !evaluateChatName(w.name, settings).matched
      )
        continue;
      syncDiscoveredGroups([{ jid, subject: w.name }], settings);
      const ws = db
        .prepare("SELECT id FROM workspaces WHERE whatsapp_jid=?")
        .get(jid);
      if (!ws) {
        this.windows.delete(jid);
        continue;
      }
      const selected: WAMessage[] = [];
      messages.sort(
        (a, b) => Number(b.messageTimestamp) - Number(a.messageTimestamp),
      );
      const ids = new Set<string>();
      for (const m of messages) {
        if (
          !w.oldest ||
          Number(m.messageTimestamp) <= Number(w.oldest.messageTimestamp)
        )
          w.oldest = m;
        const id = m.key.id!;
        if (
          !isRealMessage(m) ||
          !shouldIncrementChatUnread(m) ||
          w.seen.has(id) ||
          ids.has(id)
        )
          continue;
        ids.add(id);
        selected.push(m);
        if (w.seen.size + selected.length === w.target) break;
      }
      const insert =
        db.prepare(`INSERT INTO messages(id,workspace_id,sender_name,direction,body,ai_generated,sent_at)
        VALUES(?,?,?,'inbound',?,0,?) ON CONFLICT(id) DO NOTHING`);
      let added = 0;
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const m of selected.reverse()) {
          const sender =
            m.pushName?.trim() ||
            m.key.participant?.split("@")[0] ||
            "Grup üyesi";
          added += Number(
            insert.run(
              messageId(jid, m.key.id!),
              ws.id,
              sender,
              text(m).trim() || "[Desteklenmeyen mesaj]",
              new Date(Number(m.messageTimestamp) * 1000).toISOString(),
            ).changes,
          );
        }
        db.prepare(
          "UPDATE workspaces SET unread_count=unread_count+? WHERE id=?",
        ).run(added, ws.id);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      if(w.oldest?.key.id){
        db.prepare(`INSERT INTO history_cursor(workspace_id,anchor,stamp) VALUES(?,?,?)
          ON CONFLICT(workspace_id) DO UPDATE SET anchor=excluded.anchor,stamp=excluded.stamp
          WHERE stamp IS NULL OR stamp>excluded.stamp`).run(ws.id,JSON.stringify(w.oldest.key),Number(w.oldest.messageTimestamp)*1000);
      }
      for (const id of ids) w.seen.add(id);
      this.imported += added;
      const oldest = w.oldest;
      if (w.seen.size < w.target && oldest && w.requested !== oldest.key.id) {
        w.requested = oldest.key.id!;
        requests.push(
          fetchOlder(
            Math.min(50, w.target - w.seen.size),
            oldest.key,
            Number(oldest.messageTimestamp) * 1000,
          ),
        );
      }
    }
    await Promise.all(requests);
  }
}
