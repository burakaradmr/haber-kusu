import type { WorkspaceSummary } from "./types";

export interface ChatFilter {
  folder?: string;
  last?: string;
  read?: string;
  reply?: string;
  type?: string;
  mark?: string;
}

const DAYS: Record<string, number> = { today: 0, week: 6, month: 29, old: 29 };

/** Sohbet listesindeki filtreler; boş bırakılan hiçbir şeyi elemez. */
export function passesFilter(
  w: Pick<WorkspaceSummary, "id" | "lastMessageAt" | "unreadCount" | "whatsappJid" | "important" | "markedCount" | "openTodoCount">,
  f: ChatFilter,
  around: { folder?: string; waiting: boolean },
  now = new Date(),
): boolean {
  if (f.folder && (f.folder === "none" ? !!around.folder : around.folder !== f.folder)) return false;
  if (f.last) {
    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (DAYS[f.last] ?? 0));
    const recent = !!w.lastMessageAt && Date.parse(w.lastMessageAt) >= from.getTime();
    if (recent === (f.last === "old")) return false;
  }
  if (f.read && w.unreadCount > 0 !== (f.read === "unread")) return false;
  if (f.reply && around.waiting !== (f.reply === "waiting")) return false;
  if (f.type && !!w.whatsappJid?.endsWith("@g.us") !== (f.type === "group")) return false;
  if (f.mark === "star" && !w.important) return false;
  if (f.mark === "marked" && !w.markedCount) return false;
  if (f.mark === "todo" && !w.openTodoCount) return false;
  return true;
}
