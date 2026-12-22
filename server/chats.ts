import type { WhatsAppChat } from "../shared/types.js";
import { db, newId } from "./db.js";
import { pickColor } from "./groups.js";

export const isGroup = (jid: string) => jid.endsWith("@g.us");
export const isPerson = (jid: string) => /^\d+(:\d+)?@(s\.whatsapp\.net|lid)$/.test(jid);
/** Aynı kişinin telefon, bilgisayar gibi cihazlarını tek kimlikte toplar. */
const plain = (jid: string) => jid.replace(/:\d+@/, "@");

interface ContactInfo {
  id?: string | null;
  lid?: string | null;
  phoneNumber?: string | null;
  name?: string | null;
  notify?: string | null;
  verifiedName?: string | null;
}

/**
 * Seçim ekranı için sohbet adları. Yalnız bellekte durur: yazışılmayan kişiler ve
 * eklenmeyen gruplar veritabanına yazılmaz.
 */
export class ChatDirectory {
  private entries = new Map<string, { saved?: string; own?: string; lastAt: number; members?: number }>();
  private communities = new Set<string>();
  private phoneOf = new Map<string, string>();

  clear() {
    this.entries.clear();
    this.communities.clear();
    this.phoneOf.clear();
  }

  /** WhatsApp aynı kişiyi bazen numarayla, bazen gizli kimlikle (@lid) gönderir. */
  canonical(jid: string) {
    const id = plain(jid);
    return this.phoneOf.get(id) ?? id;
  }

  /** Bir kişinin bilinen bütün kimlikleri. */
  aliases(jid: string): string[] {
    const id = this.canonical(jid);
    return [...new Set([plain(jid), id, ...[...this.phoneOf].filter(([, phone]) => phone === id).map(([lid]) => lid)])];
  }

  link(a?: string | null, b?: string | null) {
    if (!a || !b) return;
    const [x, y] = [plain(a), plain(b)];
    const lid = [x, y].find((j) => j.endsWith("@lid"));
    const phone = [x, y].find((j) => j.endsWith("@s.whatsapp.net"));
    if (!lid || !phone || this.phoneOf.get(lid) === phone) return;
    this.phoneOf.set(lid, phone);
    const early = this.entries.get(lid);
    if (!early) return;
    this.entries.delete(lid);
    const entry = this.entry(phone);
    entry.saved ??= early.saved;
    entry.own ??= early.own;
    entry.lastAt = Math.max(entry.lastAt, early.lastAt);
  }

  private entry(jid: string) {
    const id = this.canonical(jid);
    let entry = this.entries.get(id);
    if (!entry) this.entries.set(id, (entry = { lastAt: 0 }));
    return entry;
  }

  contact(c: ContactInfo) {
    if (!c.id || !isPerson(c.id)) return;
    this.link(c.id, c.lid);
    this.link(c.id, c.phoneNumber);
    this.link(c.lid, c.phoneNumber);
    const entry = this.entry(c.id);
    if (c.name?.trim()) entry.saved = c.name.trim().slice(0, 120);
    const own = c.notify?.trim() || c.verifiedName?.trim();
    if (own) entry.own = own.slice(0, 120);
  }

  group(jid: string, subject: string, members?: number) {
    if (!subject.trim() || this.communities.has(jid)) return;
    const entry = this.entry(jid);
    entry.saved = subject.trim().slice(0, 120);
    if (members) entry.members = members;
  }

  /** Topluluğun çatısı: içinde yazışılmaz, duyuru grubuyla aynı adı taşıyıp listede çift görünür. */
  community(jid: string) {
    this.communities.add(jid);
    this.entries.delete(jid);
  }

  seen(jid: string, at: number, pushName?: string | null) {
    const entry = this.entry(jid);
    entry.lastAt = Math.max(entry.lastAt, at);
    if (pushName?.trim()) entry.own = pushName.trim().slice(0, 120);
  }

  get(jid: string): WhatsAppChat | null {
    const id = this.canonical(jid);
    const entry = this.entries.get(id);
    if (!entry) return null;
    return {
      jid: id,
      name: entry.saved ?? entry.own ?? (id.endsWith("@lid") ? "Adsız kişi" : `+${id.split("@")[0]}`),
      kind: isGroup(id) ? "group" : "person",
      lastAt: entry.lastAt ? new Date(entry.lastAt).toISOString() : null,
      members: entry.members,
    };
  }

  /** Telefondaki rehber geldi mi: mesaj yazanın profil adı rehber sayılmaz. */
  hasContacts() {
    return [...this.entries].some(([jid, e]) => !isGroup(jid) && e.saved);
  }

  list(): WhatsAppChat[] {
    return [...this.entries]
      // Adı da son mesajı da bilinmeyen numaralar ve adı alınamayan gruplar listeyi doldurmasın.
      .filter(([jid, e]) => e.saved || (!isGroup(jid) && (e.own || e.lastAt)))
      .map(([jid]) => this.get(jid)!)
      .sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? "") || a.name.localeCompare(b.name, "tr"));
  }
}

// "Takip etme" denen kişiler. Adı tutulmaz, yalnız kimliği: yeniden kaydedilmesin diye.
db.exec("CREATE TABLE IF NOT EXISTS ignored_chats (jid TEXT PRIMARY KEY)");
export const ignoreChat = (jids: string[]) => {
  for (const jid of jids) db.prepare("INSERT OR IGNORE INTO ignored_chats (jid) VALUES (?)").run(jid);
};
export const unignoreChat = (jids: string[]) => {
  for (const jid of jids) db.prepare("DELETE FROM ignored_chats WHERE jid = ?").run(jid);
};
export const isIgnored = (jids: string[]) =>
  jids.some((jid) => db.prepare("SELECT 1 FROM ignored_chats WHERE jid = ?").get(jid));

const PICKED = { group: "=", person: "@" } as const;

/** Ad kuralından bağımsız takip edilen sohbet: yazışılan kişi veya elle eklenen grup. */
export function findPicked(jids: string[]) {
  const query = db.prepare(`SELECT id, client_name, whatsapp_jid FROM workspaces
    WHERE whatsapp_jid = ? AND matched_prefix IN ('=', '@')`);
  for (const jid of new Set(jids)) {
    const row = query.get(jid);
    if (row) return { id: String(row.id), name: String(row.client_name), jid: String(row.whatsapp_jid) };
  }
  return null;
}

export function followChat(chat: WhatsAppChat): string {
  const existing = db.prepare("SELECT id FROM workspaces WHERE whatsapp_jid = ?").get(chat.jid);
  if (existing) return String(existing.id);
  const id = newId("ws");
  db.prepare(`
    INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?)
  `).run(id, chat.name, chat.jid, PICKED[chat.kind], chat.name,
    chat.kind === "group" ? "WhatsApp Grubu" : "WhatsApp Kişisi", pickColor(chat.name), new Date().toISOString());
  return id;
}
