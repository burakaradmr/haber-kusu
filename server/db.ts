import { buildMemory, type MemoryFlag } from "./memory.js";
import { customerMessages, inferPreferences } from "./ai.js";
import { habit } from "./habit.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  AppSettings,
  CalendarEvent,
  CommunicationProfile,
  FilteredChatLog,
  Message,
  TodoItem,
  WorkspaceDetail,
  WorkspaceFile,
  WorkspaceSummary,
} from "../shared/types.js";

export const DATA_DIR = process.env.WW_DATA_DIR || path.resolve(process.cwd(), "data");
export const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DB_PATH = process.env.WW_DB_PATH || path.join(DATA_DIR, "whatsapp-workspace.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    company_name TEXT NOT NULL,
    prefixes_json TEXT NOT NULL,
    separator TEXT NOT NULL,
    case_sensitive INTEGER NOT NULL DEFAULT 0,
    auto_create_workspace INTEGER NOT NULL DEFAULT 1,
    webhook_secret TEXT NOT NULL,
    whatsapp_provider TEXT NOT NULL DEFAULT 'simulator',
    evolution_base_url TEXT NOT NULL DEFAULT '',
    evolution_instance TEXT NOT NULL DEFAULT '',
    evolution_api_key TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    whatsapp_group_name TEXT NOT NULL UNIQUE,
    matched_prefix TEXT NOT NULL,
    client_name TEXT NOT NULL,
    company_or_role TEXT NOT NULL DEFAULT '',
    avatar_color TEXT NOT NULL DEFAULT '#2D5A3D',
    status TEXT NOT NULL DEFAULT 'active',
    unread_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS communication_profiles (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    tone TEXT NOT NULL,
    preferred_length TEXT NOT NULL,
    response_speed TEXT NOT NULL,
    do_list_json TEXT NOT NULL,
    dont_list_json TEXT NOT NULL,
    manual_notes TEXT NOT NULL DEFAULT '',
    confidence REAL NOT NULL DEFAULT 0.85,
    analyzed_message_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    sender_name TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    body TEXT NOT NULL,
    ai_generated INTEGER NOT NULL DEFAULT 0,
    sent_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS memory_flags (
    message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK(state IN ('pinned','closed','failed'))
  );
  CREATE TABLE IF NOT EXISTS memory_settings (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    contact TEXT,

    manual INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS contact_profiles (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    contact TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', profile TEXT,
    PRIMARY KEY (workspace_id,contact)
  );
  CREATE TABLE IF NOT EXISTS history_cursor (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    anchor TEXT, stamp INTEGER, requested INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    uploaded_by TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'upload',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL,
    ends_at TEXT,
    event_type TEXT NOT NULL DEFAULT 'toplanti',
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS todos (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal',
    due_date TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS filtered_chat_logs (
    id TEXT PRIMARY KEY,
    chat_name TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    message_preview TEXT NOT NULL,
    matched INTEGER NOT NULL,
    matched_prefix TEXT,
    reason TEXT NOT NULL,
    received_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_ws_sent ON messages(workspace_id, sent_at);
  CREATE INDEX IF NOT EXISTS idx_todos_ws ON todos(workspace_id, completed);
  CREATE INDEX IF NOT EXISTS idx_events_ws ON calendar_events(workspace_id, starts_at);
  CREATE INDEX IF NOT EXISTS idx_logs_received ON filtered_chat_logs(received_at DESC);
`);

// Safe migration: add WhatsApp/Evolution columns introduced after the first schema
if (!db.prepare("PRAGMA table_info(messages)").all().some(c=>c.name==="archived")) db.exec("ALTER TABLE messages ADD COLUMN archived INTEGER NOT NULL DEFAULT 0");
const wsCols = db.prepare("PRAGMA table_info(workspaces)").all() as Array<{ name: string }>;
if (!wsCols.some((c) => c.name === "whatsapp_jid")) {
  db.exec("ALTER TABLE workspaces ADD COLUMN whatsapp_jid TEXT;");
}
if (!wsCols.some((c) => c.name === "handled_at")) db.exec("ALTER TABLE workspaces ADD COLUMN handled_at TEXT");
if (!wsCols.some((c) => c.name === "important")) db.exec("ALTER TABLE workspaces ADD COLUMN important INTEGER NOT NULL DEFAULT 0");
const settingsCols = db.prepare("PRAGMA table_info(settings)").all() as Array<{ name: string }>;
if (!settingsCols.some((c) => c.name === "evolution_api_key")) {
  db.exec("ALTER TABLE settings ADD COLUMN evolution_api_key TEXT NOT NULL DEFAULT '';");
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

export function getSettings(): AppSettings {
  const row = db.prepare("SELECT * FROM settings WHERE id = 1").get() as Record<string, unknown> | undefined;
  if (!row) {
    const secret = `whsec_${crypto.randomBytes(12).toString("hex")}`;
    db.prepare(`
      INSERT INTO settings (id, company_name, prefixes_json, separator, case_sensitive, auto_create_workspace, webhook_secret, whatsapp_provider, evolution_base_url, evolution_instance)
      VALUES (1, '', '[]', '-', 0, 1, ?, 'simulator', '', '')
    `).run(secret);
    return getSettings();
  }
  return {
    companyName: String(row.company_name),
    prefixes: JSON.parse(String(row.prefixes_json)) as string[],
    separator: String(row.separator),
    caseSensitive: Boolean(row.case_sensitive),
    autoCreateWorkspace: Boolean(row.auto_create_workspace),
    webhookSecret: String(row.webhook_secret),
    whatsappProvider: String(row.whatsapp_provider) as AppSettings["whatsappProvider"],
    evolutionBaseUrl: String(row.evolution_base_url),
    evolutionInstance: String(row.evolution_instance),
    evolutionApiKey: String(row.evolution_api_key ?? ""),
  };
}

/** Kendi mesajlarımızın yanında görünen ad. */
export const ownName = () => { const { companyName } = getSettings(); return companyName ? `${companyName} Ekip` : "Sen"; };

export function updateSettings(patch: Partial<AppSettings>): AppSettings {
  const current = getSettings();
  const next: AppSettings = {
    ...current,
    ...patch,
    prefixes: patch.prefixes
      ? Array.from(new Set(patch.prefixes.map((p) => p.trim()).filter(Boolean)))
      : current.prefixes,
  };
  db.prepare(`
    UPDATE settings
    SET company_name = ?, prefixes_json = ?, separator = ?, case_sensitive = ?,
        auto_create_workspace = ?, webhook_secret = ?, whatsapp_provider = ?,
        evolution_base_url = ?, evolution_instance = ?, evolution_api_key = ?
    WHERE id = 1
  `).run(
    next.companyName,
    JSON.stringify(next.prefixes),
    next.separator,
    next.caseSensitive ? 1 : 0,
    next.autoCreateWorkspace ? 1 : 0,
    next.webhookSecret,
    next.whatsappProvider,
    next.evolutionBaseUrl,
    next.evolutionInstance,
    next.evolutionApiKey
  );
  return getSettings();
}

function mapProfile(row: Record<string, unknown> | undefined): CommunicationProfile | null {
  if (!row) return null;
  return {
    workspaceId: String(row.workspace_id),
    summary: String(row.summary),
    tone: String(row.tone),
    preferredLength: String(row.preferred_length) as CommunicationProfile["preferredLength"],
    responseSpeed: String(row.response_speed) as CommunicationProfile["responseSpeed"],
    doList: JSON.parse(String(row.do_list_json)) as string[],
    dontList: JSON.parse(String(row.dont_list_json)) as string[],
    manualNotes: String(row.manual_notes ?? ""),
    confidence: Number(row.confidence ?? 0.85),
    analyzedMessageCount: Number(row.analyzed_message_count ?? 0),
    updatedAt: String(row.updated_at),
  };
}

const demoIds = "'ws_burak','ws_ahmet','ws_ali','ws_zeynep'";

// A real group must never inherit sample conversations or another group's history.
export function reserveGroupName(name: string) {
  db.prepare(`UPDATE workspaces SET whatsapp_group_name = '[Örnek] ' || whatsapp_group_name
    WHERE id IN (${demoIds}) AND whatsapp_jid IS NULL AND whatsapp_group_name = ?`).run(name);
}

export function findGroupWorkspace(jid: string, name: string) {
  reserveGroupName(name);
  return db.prepare(`SELECT id FROM workspaces WHERE whatsapp_jid = ?
    OR (whatsapp_jid IS NULL AND id NOT IN (${demoIds}) AND lower(whatsapp_group_name) = lower(?))
    ORDER BY whatsapp_jid IS NULL LIMIT 1`).get(jid, name) as {id: string} | undefined;
}

export function listWorkspaces(): WorkspaceSummary[] {
  const rows = db.prepare(`
    SELECT w.*,
      (SELECT m.sent_at FROM messages m WHERE m.workspace_id = w.id ORDER BY m.sent_at DESC LIMIT 1) AS last_message_at,
      (SELECT CASE WHEN m.direction = 'outbound' THEN 'Sen: ' WHEN w.whatsapp_jid LIKE '%@g.us' THEN m.sender_name || ': ' ELSE '' END || m.body
        FROM messages m WHERE m.workspace_id = w.id ORDER BY m.sent_at DESC LIMIT 1) AS last_message_preview,
      (SELECT COUNT(*) FROM todos t WHERE t.workspace_id = w.id AND t.completed = 0) AS open_todo_count,
      (SELECT COUNT(*) FROM memory_flags g JOIN messages m ON m.id = g.message_id WHERE m.workspace_id = w.id AND g.state = 'pinned') AS marked_count,
      (SELECT COUNT(*) FROM calendar_events e WHERE e.workspace_id = w.id AND e.completed = 0) AS upcoming_event_count,
      (SELECT COUNT(*) FROM files f WHERE f.workspace_id = w.id) AS file_count
    FROM workspaces w
    ${process.env.WW_HIDE_DEMO === "1" ? `WHERE w.whatsapp_jid IS NOT NULL OR w.id NOT IN (${demoIds})` : ""}
    ORDER BY COALESCE(last_message_at, w.created_at) DESC
  `).all() as Record<string, unknown>[];

  const profileStmt = db.prepare("SELECT * FROM communication_profiles WHERE workspace_id = ?");

  return rows.map((r) => {
    const id = String(r.id);
    const prof = profileStmt.get(id) as Record<string, unknown> | undefined;
    return {
      id,
      whatsappGroupName: String(r.whatsapp_group_name),
      whatsappJid: r.whatsapp_jid ? String(r.whatsapp_jid) : null,
      matchedPrefix: String(r.matched_prefix),
      clientName: String(r.client_name),
      companyOrRole: String(r.company_or_role),
      avatarColor: String(r.avatar_color),
      status: String(r.status) as WorkspaceSummary["status"],
      unreadCount: Number(r.unread_count),
      handledAt: r.handled_at ? String(r.handled_at) : null,
      important: Boolean(r.important),
      lastMessageAt: r.last_message_at ? String(r.last_message_at) : null,
      lastMessagePreview: r.last_message_preview ? String(r.last_message_preview) : null,
      openTodoCount: Number(r.open_todo_count),
      markedCount: Number(r.marked_count),
      upcomingEventCount: Number(r.upcoming_event_count),
      fileCount: Number(r.file_count),
      profile: mapProfile(prof),
      createdAt: String(r.created_at),
    };
  });
}

export const toTodo = (t: Record<string, unknown>): TodoItem => ({
  id: String(t.id),
  workspaceId: String(t.workspace_id),
  title: String(t.title),
  // Mesaja bağlıysa "Kaynak: …" satırı gereksizdir, mesajın kendisi gösterilir.
  details: t.message_id && String(t.details).startsWith("Kaynak: ") ? "" : String(t.details),
  priority: String(t.priority) as TodoItem["priority"],
  dueDate: t.due_date ? String(t.due_date) : null,
  completed: Boolean(t.completed),
  status: String(t.status) as TodoItem["status"],
  ...(t.message_id ? { messageId: String(t.message_id) } : {}),
  source: String(t.source) as TodoItem["source"],
  createdAt: String(t.created_at),
});

export const toFile = (f: Record<string, unknown>): WorkspaceFile => ({
  id: String(f.id),
  workspaceId: String(f.workspace_id),
  originalName: String(f.original_name),
  mimeType: String(f.mime_type),
  sizeBytes: Number(f.size_bytes),
  uploadedBy: String(f.uploaded_by),
  source: String(f.source) as WorkspaceFile["source"],
  note: String(f.note),
  createdAt: String(f.created_at),
  ...(f.message_id ? {
    messageId: String(f.message_id), kind: String(f.kind) as WorkspaceFile["kind"],
    width: Number(f.width) || undefined, height: Number(f.height) || undefined, seconds: Number(f.seconds) || undefined,
  } : {}),
});

export function getWorkspaceDetail(id: string): WorkspaceDetail | null {
  const summary = listWorkspaces().find((w) => w.id === id);
  if (!summary) return null;

  const messages = (
    db.prepare("SELECT * FROM messages WHERE workspace_id = ? ORDER BY sent_at ASC, rowid ASC").all(id) as Record<string, unknown>[]
  ).map<Message>((m) => ({
    id: String(m.id),
    workspaceId: String(m.workspace_id),
    senderName: String(m.sender_name),
    direction: String(m.direction) as Message["direction"],
    body: String(m.body),
    aiGenerated: Boolean(m.ai_generated),
    archived: Boolean(m.archived),
    sentAt: String(m.sent_at),
  }));

  const files = db.prepare("SELECT * FROM files WHERE workspace_id = ? ORDER BY created_at DESC").all(id).map(toFile);

  const events = (
    db.prepare("SELECT * FROM calendar_events WHERE workspace_id = ? ORDER BY starts_at ASC").all(id) as Record<string, unknown>[]
  ).map<CalendarEvent>((e) => ({
    id: String(e.id),
    workspaceId: String(e.workspace_id),
    title: String(e.title),
    description: String(e.description),
    startsAt: String(e.starts_at),
    endsAt: e.ends_at ? String(e.ends_at) : null,
    eventType: String(e.event_type) as CalendarEvent["eventType"],
    completed: Boolean(e.completed),
    createdAt: String(e.created_at),
  }));

  const todos = db.prepare("SELECT * FROM todos WHERE workspace_id = ? ORDER BY completed ASC, created_at DESC").all(id).map(toTodo);

  const config = db.prepare("SELECT contact,manual FROM memory_settings WHERE workspace_id=?").get(id);
  const contact = config?.contact ? String(config.contact) : null;
  const selected = contact ? db.prepare("SELECT notes,profile FROM contact_profiles WHERE workspace_id=? AND contact=?").get(id,contact) : null;
  const flags = db.prepare("SELECT message_id,state FROM memory_flags JOIN messages ON messages.id=message_id WHERE workspace_id=?").all(id) as MemoryFlag[];
  const failed = new Set(flags.filter(f=>f.state==="failed").map(f=>f.message_id));
  for (const message of messages) if(failed.has(message.id)) message.failed=true;
  const hidden = new Set(flags.filter(f=>f.state==="closed").map(f=>f.message_id));
  const eligible = messages.filter(m=>!hidden.has(m.id));
  const inbound = contact ? eligible.filter(m=>m.direction==="inbound" && m.senderName===contact)
    : summary.matchedPrefix.startsWith("=") ? [] : customerMessages(summary.clientName,eligible);
  if ((contact || !config?.manual) && inbound.length && (!summary.profile || inbound.length!==summary.profile.analyzedMessageCount || !!contact)) {
    summary.profile = inferPreferences(id, contact || summary.clientName, inbound, contact ? String(selected?.notes??"") : summary.profile?.manualNotes);
  }

  if(contact && !inbound.length) summary.profile = inferPreferences(id,contact,[],String(selected?.notes??""));
  if(contact && selected?.profile){
    const saved=JSON.parse(String(selected.profile)) as CommunicationProfile;
    if(saved.analyzedMessageCount===inbound.length) summary.profile={...saved,manualNotes:String(selected.notes)};
  }
  // Grupta kimin seçildiği belli değilse alışkanlık da yoktur.
  const { traits, looked } = habit(inbound);
  return {
    ...summary, contact, habits: { traits, looked }, memory:buildMemory(messages,flags), localModel: process.env.WW_AI_PROVIDER==="local",
    lastInboundId: db.prepare("SELECT id FROM messages WHERE workspace_id = ? AND archived=0 AND direction = 'inbound' ORDER BY rowid DESC LIMIT 1").get(id)?.id as string | undefined,
    messages,
    files,
    events,
    todos,
  };
}

export function upsertProfile(profile: CommunicationProfile): CommunicationProfile {
  db.prepare(`
    INSERT INTO communication_profiles (
      workspace_id, summary, tone, preferred_length, response_speed,
      do_list_json, dont_list_json, manual_notes, confidence, analyzed_message_count, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(workspace_id) DO UPDATE SET
      summary = excluded.summary,
      tone = excluded.tone,
      preferred_length = excluded.preferred_length,
      response_speed = excluded.response_speed,
      do_list_json = excluded.do_list_json,
      dont_list_json = excluded.dont_list_json,
      manual_notes = excluded.manual_notes,
      confidence = excluded.confidence,
      analyzed_message_count = excluded.analyzed_message_count,
      updated_at = excluded.updated_at
  `).run(
    profile.workspaceId,
    profile.summary,
    profile.tone,
    profile.preferredLength,
    profile.responseSpeed,
    JSON.stringify(profile.doList),
    JSON.stringify(profile.dontList),
    profile.manualNotes,
    profile.confidence,
    profile.analyzedMessageCount,
    profile.updatedAt
  );
  return profile;
}

export function listFilteredLogs(limit = 40): FilteredChatLog[] {
  const rows = db
    .prepare("SELECT * FROM filtered_chat_logs ORDER BY received_at DESC LIMIT ?")
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    chatName: r.matched ? String(r.chat_name) : "Filtre dışı sohbet",
    senderName: r.matched ? String(r.sender_name) : "",
    messagePreview: r.matched ? String(r.message_preview) : "",
    matched: Boolean(r.matched),
    matchedPrefix: r.matched_prefix ? String(r.matched_prefix) : null,
    reason: String(r.reason),
    receivedAt: String(r.received_at),
  }));
}

export function logFilteredChat(entry: Omit<FilteredChatLog, "id" | "receivedAt">): FilteredChatLog {
  const id = newId("log");
  const receivedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO filtered_chat_logs (id, chat_name, sender_name, message_preview, matched, matched_prefix, reason, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    entry.matched ? entry.chatName : "Filtre dışı sohbet",
    entry.matched ? entry.senderName : "",
    entry.matched ? entry.messagePreview.slice(0, 180) : "",
    entry.matched ? 1 : 0,
    entry.matchedPrefix,
    entry.reason,
    receivedAt
  );
  return { id, ...entry, receivedAt };
}

export function countFilteredChats(matched: boolean): number {
  const row = db
    .prepare("SELECT COUNT(*) AS c FROM filtered_chat_logs WHERE matched = ?")
    .get(matched ? 1 : 0) as { c: number };
  return Number(row.c);
}
