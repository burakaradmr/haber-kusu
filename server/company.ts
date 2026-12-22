import { Router } from "express";
import { z } from "zod";
import type { Message } from "../shared/types.js";
import type { ChatKind, CompanyDetail, CompanyInput, CompanySummary, Rank, Waiting } from "../shared/company.js";
import { buildBrief, toSource, type ChatMessages } from "./company-brief.js";
import { db, listWorkspaces, newId } from "./db.js";
import { waitingOrder } from "./order.js";

// Mevcut sohbet alanlarına dokunmaz: şirket, alanları bir araya getiren ayrı bir katmandır.
db.exec(`
  CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS company_chats (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL CHECK (kind IN ('person', 'group')),
    sort INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_company_chats ON company_chats(company_id, sort);
`);

const STREAM_LIMIT = 200;

export class CompanyError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function loadChats(companyId: string): ChatMessages[] {
  const chats = db.prepare(`SELECT c.workspace_id, c.role, c.kind, w.client_name, w.whatsapp_group_name, w.avatar_color, w.handled_at, w.important
    FROM company_chats c JOIN workspaces w ON w.id = c.workspace_id
    WHERE c.company_id = ? ORDER BY c.sort`).all(companyId);
  return withMessages(chats);
}

function withMessages(chats: Record<string, unknown>[]): ChatMessages[] {
  const messages = db.prepare("SELECT * FROM messages WHERE workspace_id = ? ORDER BY sent_at, rowid");
  const flags = db.prepare(`SELECT f.message_id, f.state FROM memory_flags f
    JOIN messages m ON m.id = f.message_id WHERE m.workspace_id = ?`);
  // Sohbette belirli bir kişi seçildiyse onun notu, yoksa sohbetin notu.
  const note = db.prepare(`SELECT CASE WHEN s.contact IS NULL THEN p.manual_notes ELSE k.notes END AS note
    FROM workspaces w LEFT JOIN memory_settings s ON s.workspace_id = w.id
    LEFT JOIN communication_profiles p ON p.workspace_id = w.id
    LEFT JOIN contact_profiles k ON k.workspace_id = w.id AND k.contact = s.contact WHERE w.id = ?`);
  return chats.map((c) => {
    const id = String(c.workspace_id);
    const marked = flags.all(id);
    const ids = (state: string) => new Set(marked.filter((f) => f.state === state).map((f) => String(f.message_id)));
    const failed = ids("failed");
    return {
      workspaceId: id,
      name: String(c.client_name),
      original: String(c.whatsapp_group_name),
      role: String(c.role),
      kind: String(c.kind) as ChatKind,
      avatarColor: String(c.avatar_color),
      closed: ids("closed"),
      marked: ids("pinned"),
      handledAt: c.handled_at ? String(c.handled_at) : null,
      important: Boolean(c.important),
      note: String(note.get(id)?.note ?? "").trim(),
      messages: messages.all(id).map<Message>((m) => ({
        id: String(m.id),
        workspaceId: id,
        senderName: String(m.sender_name),
        direction: String(m.direction) as Message["direction"],
        body: String(m.body),
        aiGenerated: Boolean(m.ai_generated),
        archived: Boolean(m.archived),
        failed: failed.has(String(m.id)),
        sentAt: String(m.sent_at),
      })),
    };
  });
}

export function getCompany(id: string, now = Date.now()): CompanyDetail | null {
  const row = db.prepare("SELECT id, name FROM companies WHERE id = ?").get(id);
  if (!row) return null;
  const chats = loadChats(id);
  const brief = buildBrief(chats, now);
  const stream = chats
    .flatMap((c) => c.messages.map((m) => ({
      ...toSource(chats, c, m),
      mine: m.direction === "outbound",
    })))
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    .slice(-STREAM_LIMIT);
  return {
    id: String(row.id),
    name: String(row.name),
    chats: chats.map(({ workspaceId, name, role, kind, avatarColor }) => ({ workspaceId, name, role, kind, avatarColor })),
    waiting: brief.waiting.length,
    conflicts: brief.conflicts.length,
    oldestWaitingAt: brief.waiting.map((w) => w.since).sort()[0] ?? null,
    lastWaitingAt: brief.waiting[0]?.sentAt ?? null,
    brief,
    stream,
  };
}

/** Klasörler, bütün cevap bekleyenler ve kullanıcının sırası. */
export function overview(now = Date.now()): { companies: CompanySummary[]; queue: Waiting[]; order: Rank[] } {
  const queue = looseWaiting(now);
  const order = waitingOrder();
  const place = (id: string) => order.findIndex((r) => r.id === id);
  const companies = db.prepare("SELECT id FROM companies ORDER BY created_at").all()
    .map((r) => {
      const { brief, stream: _stream, ...summary } = getCompany(String(r.id), now)!;
      queue.push(...brief.waiting.map((w) => ({ ...w, folder: { id: summary.id, name: summary.name } })));
      return summary;
    })
    .sort((a, b) => place(a.id) - place(b.id));
  return { companies, queue: queue.sort((a, b) => b.sentAt.localeCompare(a.sentAt)), order };
}

/** Klasöre konmamış sohbetlerde cevap bekleyenler: klasör açmak zorunlu değil. */
function looseWaiting(now = Date.now()): Waiting[] {
  const inFolder = new Set(db.prepare("SELECT workspace_id FROM company_chats").all().map((r) => String(r.workspace_id)));
  const chats = listWorkspaces().filter((w) => !inFolder.has(w.id)).map((w) => ({
    workspace_id: w.id,
    client_name: w.clientName,
    whatsapp_group_name: w.whatsappGroupName,
    avatar_color: w.avatarColor,
    handled_at: w.handledAt,
    important: w.important,
    role: "",
    kind: w.whatsappJid?.endsWith("@g.us") ? "group" : "person",
  }));
  return buildBrief(withMessages(chats), now).waiting;
}

export function saveCompany(input: CompanyInput, id?: string): CompanyDetail {
  if (id && !db.prepare("SELECT 1 FROM companies WHERE id = ?").get(id)) throw new CompanyError(404, "Klasör bulunamadı.");
  const target = id ?? newId("co");
  if (new Set(input.chats.map((c) => c.workspaceId)).size !== input.chats.length)
    throw new CompanyError(400, "Aynı sohbet iki kez seçilmiş.");
  for (const c of input.chats) {
    const chat = db.prepare(`SELECT w.client_name, c.company_id, co.name FROM workspaces w
      LEFT JOIN company_chats c ON c.workspace_id = w.id LEFT JOIN companies co ON co.id = c.company_id
      WHERE w.id = ?`).get(c.workspaceId);
    if (!chat) throw new CompanyError(400, "Seçilen sohbet bulunamadı.");
    if (chat.company_id && chat.company_id !== target)
      throw new CompanyError(409, `${chat.client_name} zaten ${chat.name} klasöründe.`);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name`).run(target, input.name, new Date().toISOString());
    db.prepare("DELETE FROM company_chats WHERE company_id = ?").run(target);
    const add = db.prepare("INSERT INTO company_chats (workspace_id, company_id, role, kind, sort) VALUES (?, ?, ?, ?, ?)");
    input.chats.forEach((c, i) => add.run(c.workspaceId, target, c.role, c.kind, i));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return getCompany(target)!;
}

/** Yalnız uygulamadaki adı ve açıklamayı değiştirir; boş ad WhatsApp'taki ada döner. */
export function labelChat(workspaceId: string, name: string, role?: string): boolean {
  const chat = db.prepare("SELECT client_name, whatsapp_group_name, matched_prefix FROM workspaces WHERE id = ?").get(workspaceId);
  if (!chat) return false;
  const [old, next] = [String(chat.client_name), name || String(chat.whatsapp_group_name)];
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE workspaces SET client_name = ? WHERE id = ?").run(next, workspaceId);
    // Birebir sohbette gönderen adı sohbetin adıdır; eski mesajlar başka biri gibi kalmasın.
    if (chat.matched_prefix === "@" && next !== old) {
      db.prepare("UPDATE messages SET sender_name = ? WHERE workspace_id = ? AND direction = 'inbound' AND sender_name = ?").run(next, workspaceId, old);
      db.prepare("UPDATE memory_settings SET contact = ? WHERE workspace_id = ? AND contact = ?").run(next, workspaceId, old);
      db.prepare("UPDATE OR REPLACE contact_profiles SET contact = ? WHERE workspace_id = ? AND contact = ?").run(next, workspaceId, old);
    }
    if (role !== undefined) db.prepare("UPDATE company_chats SET role = ? WHERE workspace_id = ?").run(role, workspaceId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return true;
}

/** Sohbeti klasöre koyar ("new": kendi adıyla yeni klasör) veya klasörden çıkarır (null). */
export function moveChat(workspaceId: string, folder: string | null): string | null {
  const chat = db.prepare(`SELECT w.client_name, w.whatsapp_jid, c.role, c.kind FROM workspaces w
    LEFT JOIN company_chats c ON c.workspace_id = w.id WHERE w.id = ?`).get(workspaceId);
  if (!chat) throw new CompanyError(404, "Sohbet bulunamadı.");
  if (folder && folder !== "new" && !db.prepare("SELECT 1 FROM companies WHERE id = ?").get(folder))
    throw new CompanyError(404, "Klasör bulunamadı.");
  const target = folder === "new" ? newId("co") : folder;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (folder === "new")
      db.prepare("INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)").run(target, String(chat.client_name).slice(0, 80), new Date().toISOString());
    db.prepare("DELETE FROM company_chats WHERE workspace_id = ?").run(workspaceId);
    if (target)
      db.prepare(`INSERT INTO company_chats (workspace_id, company_id, role, kind, sort)
        VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM company_chats WHERE company_id = ?))`)
        .run(workspaceId, target, String(chat.role ?? ""), String(chat.kind ?? (String(chat.whatsapp_jid ?? "").endsWith("@g.us") ? "group" : "person")), target);
    dropEmptyFolders();
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return target;
}

/** Son sohbeti de çıkan klasörün içinde gösterecek bir şey kalmaz. */
export function dropEmptyFolders() {
  db.prepare("DELETE FROM companies WHERE id NOT IN (SELECT company_id FROM company_chats)").run();
}

const schema = z.object({
  name: z.string().trim().min(1, "Klasör adı gerekli.").max(80),
  chats: z.array(z.object({
    workspaceId: z.string().min(1).max(80),
    role: z.string().trim().max(60).default(""),
    kind: z.enum(["person", "group"]),
  })).min(1, "En az bir sohbet seç.").max(50),
});

function parse(body: unknown): CompanyInput {
  const result = schema.safeParse(body);
  if (!result.success) throw new CompanyError(400, result.error.issues[0]?.message ?? "Geçersiz istek.");
  return result.data;
}

export const companyRoutes = Router();
companyRoutes.get("/", (_req, res) => void res.json(overview()));
companyRoutes.post("/", (req, res) => void res.status(201).json({ company: saveCompany(parse(req.body)) }));
companyRoutes.get("/:id", (req, res) => {
  const company = getCompany(req.params.id);
  if (!company) throw new CompanyError(404, "Klasör bulunamadı.");
  res.json({ company });
});
companyRoutes.put("/:id", (req, res) => void res.json({ company: saveCompany(parse(req.body), req.params.id) }));
// Yalnız gruplamayı kaldırır; sohbetler ve mesajlar durur.
companyRoutes.delete("/:id", (req, res) => {
  const { changes } = db.prepare("DELETE FROM companies WHERE id = ?").run(req.params.id);
  if (!changes) throw new CompanyError(404, "Klasör bulunamadı.");
  res.json({ deleted: true });
});
