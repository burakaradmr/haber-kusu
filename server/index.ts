import "./env.js";
import { saveArchive } from "./archive.js";
import { companyRoutes, dropEmptyFolders, labelChat, moveChat } from "./company.js";
import { orderRoutes } from "./order.js";
import { seedSample } from "./sample.js";
import { notifyMessage, pushRoutes } from "./push.js";
import { listMedia, VIEWABLE } from "./media.js";
import { listTasks } from "./tasks.js";
import { readable } from "../shared/media.js";
import { parseExport } from "../shared/chat-export.js";
import { summarize, type Entry } from "./digest.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import { z } from "zod";
import {
  UPLOADS_DIR,
  countFilteredChats,
  db,
  getSettings,
  findGroupWorkspace,
  reserveGroupName,
  getWorkspaceDetail,
  listFilteredLogs,
  listWorkspaces,
  logFilteredChat,
  newId,
  toTodo,
  ownName,
  updateSettings,
  upsertProfile,
} from "./db.js";
import { evaluateChatName } from "./filter.js";
import {
  analyzeCommunicationProfile,
  extractTodosFromChat,
  generateReplyDraft,
} from "./ai.js";
import { normalizePairingPhone, whatsappBridge } from "./whatsapp.js";
import { pickColor, syncDiscoveredGroups } from "./groups.js";
import {
  evolutionListGroups,
  evolutionResolveGroupSubject,
  evolutionSendText,
  extractEvolutionMessage,
  isEvolutionConfigured,
  isEvolutionWebhookPayload,
} from "./evolution.js";

if (process.env.WW_DEMO === "1") seedSample();

export const app = express();
app.use(express.json({ limit: "2mb" }));

export const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")
    ) as { version?: string };
    return pkg.version || "0.1.0";
  } catch {
    return "0.1.0";
  }
})();

function normalizeUploadName(name: string): string {
  if (/[\u0080-\u00ff]/.test(name) && !/[^\u0000-\u00ff]/.test(name)) {
    const decoded = Buffer.from(name, "latin1").toString("utf8");
    if (!decoded.includes("\uFFFD")) return decoded;
  }
  return name;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const wsId = String(req.params.id || "").replace(/[^a-zA-Z0-9_-]/g, "");
      if (!wsId) return cb(new Error("Geçersiz çalışma alanı kimliği"), "");
      const dir = path.join(UPLOADS_DIR, wsId);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const originalName = normalizeUploadName(file.originalname);
      const safeBase = path
        .basename(originalName)
        .replace(/[^a-zA-Z0-9._\-\u00C0-\u024F\u011E\u011F\u0130\u0131\u015E\u015F]/g, "_")
        .slice(0, 120);
      cb(null, `${newId("f")}_${safeBase || "dosya"}`);
    },
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

// ---- Health ----
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "whatsapp-workspace",
    version: APP_VERSION,
    port: Number(process.env.PORT || 3420),
    whatsapp: whatsappBridge.getStatus().status,
    time: new Date().toISOString(),
  });
});

// ---- WhatsApp Web (Baileys QR Bridge) ----
app.get("/api/whatsapp/status", (_req, res) => {
  res.json({ whatsapp: whatsappBridge.getStatus() });
});

app.post("/api/whatsapp/connect", async (req, res) => {
  const rawPhone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
  if (rawPhone) {
    const normalized = normalizePairingPhone(rawPhone);
    if (!normalized) {
      return res.status(400).json({
        error: "Numarayı başında 0 olmadan yazın (ör. 555 111 22 33).",
      });
    }
    const status = await whatsappBridge.connect(normalized);
    return res.json({ whatsapp: status });
  }
  const status = await whatsappBridge.connect();
  res.json({ whatsapp: status });
});

app.post("/api/whatsapp/disconnect", async (_req, res) => {
  const status = await whatsappBridge.disconnect();
  res.json({ whatsapp: status });
});

app.post("/api/whatsapp/logout", async (_req, res) => {
  const status = await whatsappBridge.logout();
  res.json({ whatsapp: status });
});

app.get("/api/whatsapp/chats", async (_req, res) => {
  try {
    res.json({ chats: await whatsappBridge.listChats() });
  } catch (err) {
    res.status(409).json({ error: (err as Error).message });
  }
});

app.post("/api/whatsapp/chats/follow", (req, res) => {
  try {
    res.status(201).json({ workspaceId: whatsappBridge.follow(String(req.body?.jid ?? "")) });
  } catch (err) {
    res.status(409).json({ error: (err as Error).message });
  }
});

app.post("/api/whatsapp/sync-groups", async (_req, res) => {
  try {
    const settings = getSettings();
    if (settings.whatsappProvider === "evolution") {
      if (!isEvolutionConfigured(settings)) {
        return res.status(400).json({
          error: "Evolution API adresi ve instance adı ayarlanmalı.",
        });
      }
      const groups = await evolutionListGroups(settings, { fresh: true });
      return res.json(syncDiscoveredGroups(groups, settings));
    }
    const result = await whatsappBridge.syncGroups();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Grup taraması başarısız" });
  }
});

// ---- Settings & Filter ----
app.get("/api/settings", (_req, res) => {
  res.json({
    settings: getSettings(),
    filteredLogs: listFilteredLogs(40),
  });
});

const prefixListSchema = z
  .array(z.string().max(101).refine(p => p.trim().startsWith("=") ? p.trim().length > 1 : p.length <= 60))
  .max(100)
  .transform((list) => Array.from(new Set(list.map((p) => p.trim()).filter(Boolean))))
  .refine((list) => list.length >= 1 && list.length <= 20, {
    message: "En az 1, en fazla 20 ön ek tanımlanmalı",
  });

const settingsSchema = z.object({
  companyName: z.string().trim().min(1).max(80).optional(),
  prefixes: prefixListSchema.optional(),
  separator: z.string().trim().min(1).max(5).optional(),
  caseSensitive: z.boolean().optional(),
  autoCreateWorkspace: z.boolean().optional(),
  whatsappProvider: z.enum(["simulator", "webhook", "evolution"]).optional(),
  evolutionBaseUrl: z
    .string()
    .trim()
    .max(300)
    .refine((value) => !value || /^https?:\/\//i.test(value), {
      message: "Evolution API adresi http:// veya https:// ile başlamalı",
    })
    .optional(),
  evolutionInstance: z.string().trim().max(120).optional(),
  evolutionApiKey: z.string().trim().max(300).optional(),
});

app.put("/api/settings", (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Geçersiz ayar verisi", details: parsed.error.flatten() });
  }
  const updated = updateSettings(parsed.data);
  res.json({ settings: updated });
});

app.post("/api/filter/test", (req, res) => {
  const schema = z.object({
    chatNames: z.array(z.string()).min(1).max(50),
    prefixes: z.array(z.string()).optional(),
    separator: z.string().optional(),
    caseSensitive: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Sohbet listesi geçersiz" });
  }
  const current = getSettings();
  const effective = {
    prefixes: parsed.data.prefixes ?? current.prefixes,
    separator: parsed.data.separator ?? current.separator,
    caseSensitive: parsed.data.caseSensitive ?? current.caseSensitive,
  };
  const results = parsed.data.chatNames.map((chatName) => ({
    chatName,
    ...evaluateChatName(chatName, effective),
  }));
  res.json({ results });
});

// ---- WhatsApp Incoming Ingest (Simulator + Real Webhook + Evolution) ----
const ingestSchema = z.object({
  chatName: z.string().trim().min(1).max(160),
  senderName: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4000),
  autoProfile: z.boolean().optional(),
});

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function webhookAuthorized(req: express.Request, settings: ReturnType<typeof getSettings>): boolean {
  if (settings.whatsappProvider === "simulator") return true;
  const headerSecret = req.header("x-webhook-secret") || "";
  if (headerSecret && safeEqual(headerSecret, settings.webhookSecret)) return true;
  if (settings.whatsappProvider === "evolution") {
    const apiKeyHeader = req.header("apikey") || "";
    const expected = settings.evolutionApiKey || settings.webhookSecret;
    if (apiKeyHeader && expected && safeEqual(apiKeyHeader, expected)) return true;
  }
  return false;
}

interface IncomingMessageInput {
  chatName: string;
  senderName: string;
  body: string;
  direction?: "inbound" | "outbound";
  jid?: string | null;
  sentAt?: string;
  autoProfile?: boolean;
}

interface IncomingOutcome {
  httpStatus: number;
  payload: Record<string, unknown>;
}

async function processIncomingMessage(input: IncomingMessageInput): Promise<IncomingOutcome> {
  const settings = getSettings();
  const chatName = input.chatName.trim();
  const senderName = input.senderName.trim();
  const body = input.body.trim();
  const direction = input.direction ?? "inbound";

  const evalResult = evaluateChatName(chatName, settings, !!input.jid?.endsWith("@g.us"));
  const log = logFilteredChat({
    chatName,
    senderName,
    messagePreview: body,
    matched: evalResult.matched,
    matchedPrefix: evalResult.matchedPrefix,
    reason: evalResult.reason,
  });

  if (!evalResult.matched || !evalResult.matchedPrefix || !evalResult.clientName) {
    return {
      httpStatus: 200,
      payload: {
        accepted: false,
        filtered: true,
        reason: evalResult.reason,
        log,
      },
    };
  }

  const existing = (
    input.jid
      ? findGroupWorkspace(input.jid, chatName)
      : db
          .prepare("SELECT id FROM workspaces WHERE lower(whatsapp_group_name) = lower(?)")
          .get(chatName)
  ) as { id: string } | undefined;

  let createdWorkspace = false;
  let workspaceId: string;

  if (!existing) {
    if (!settings.autoCreateWorkspace) {
      return {
        httpStatus: 200,
        payload: {
          accepted: false,
          filtered: false,
          reason: "Ön ek eşleşti fakat otomatik çalışma alanı oluşturma ayarı kapalı.",
          log,
        },
      };
    }
    workspaceId = newId("ws");
    db.prepare(`
      INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
      VALUES (?, ?, ?, ?, ?, 'WhatsApp Grubu', ?, 'active', ?, ?)
    `).run(
      workspaceId,
      chatName,
      input.jid || null,
      evalResult.matchedPrefix,
      evalResult.clientName,
      pickColor(evalResult.clientName),
      direction === "inbound" ? 1 : 0,
      new Date().toISOString()
    );
    createdWorkspace = true;
  } else {
    workspaceId = existing.id;
    if (input.jid) {
      db.prepare("UPDATE workspaces SET whatsapp_jid = ? WHERE id = ?").run(input.jid, workspaceId);
    }
    if (direction === "inbound") {
      db.prepare("UPDATE workspaces SET unread_count = unread_count + 1 WHERE id = ?").run(workspaceId);
    }
  }

  const msgId = newId("msg");
  const sentAt = input.sentAt || new Date().toISOString();
  db.prepare(`
    INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `).run(msgId, workspaceId, senderName, direction, body, sentAt);
  if (direction === "inbound") notifyMessage(workspaceId, senderName, body, sentAt);

  if (input.autoProfile) {
    const detail = getWorkspaceDetail(workspaceId);
    if (detail) {
      const { profile } = await analyzeCommunicationProfile(
        workspaceId,
        detail.clientName,
        detail.messages,
        detail.profile?.manualNotes || ""
      );
      upsertProfile(profile);
    }
  }

  return {
    httpStatus: 201,
    payload: {
      accepted: true,
      filtered: false,
      createdWorkspace,
      workspaceId,
      messageId: msgId,
      log,
    },
  };
}

app.post("/api/whatsapp/ingest", async (req, res) => {
  const settings = getSettings();
  if (!webhookAuthorized(req, settings)) {
    return res.status(401).json({ error: "Geçersiz webhook anahtarı" });
  }

  if (settings.whatsappProvider === "evolution" && isEvolutionWebhookPayload(req.body)) {
    const parsedEvent = extractEvolutionMessage(req.body);
    if (parsedEvent.kind === "ignored") {
      return res.status(200).json({
        accepted: false,
        ignored: true,
        reason: parsedEvent.reason,
      });
    }

    const inbound = parsedEvent.message;
    let chatName: string;
    if (inbound.jid.endsWith("@g.us")) {
      try {
        const subject = await evolutionResolveGroupSubject(settings, inbound.jid);
        if (!subject) {
          return res.status(503).json({
            error: "Grup adı Evolution API'den çözülemedi; webhook tekrar denenecek.",
          });
        }
        chatName = subject;
      } catch (err) {
        return res.status(503).json({
          error: err instanceof Error ? err.message : "Evolution API'ye ulaşılamadı.",
        });
      }
    } else {
      return res.json({ accepted: false, ignored: true, reason: "Yalnızca grup mesajları alınır." });
    }

    const outcome = await processIncomingMessage({
      chatName,
      senderName: inbound.senderName,
      body: inbound.body,
      jid: inbound.jid,
      sentAt: inbound.timestamp,
      autoProfile: false,
    });
    return res.status(outcome.httpStatus).json(outcome.payload);
  }

  const parsed = ingestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Geçersiz mesaj verisi", details: parsed.error.flatten() });
  }

  const outcome = await processIncomingMessage(parsed.data);
  res.status(outcome.httpStatus).json(outcome.payload);
});

// ---- Workspaces ----
app.get("/api/workspaces", (_req, res) => {
  const settings = getSettings();
  const workspaces = listWorkspaces();
  const ignoredCount = countFilteredChats(false);
  res.json({ workspaces, settings, ignoredCount });
});

app.post("/api/workspaces", (req, res) => {
  const schema = z.object({
    clientName: z.string().trim().min(1).max(80),
    prefix: z.string().trim().min(1).max(30).optional(),
    companyOrRole: z.string().trim().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Kişi adı gerekli" });
  }
  const settings = getSettings();
  const clientName = parsed.data.clientName;
  const prefix = parsed.data.prefix || settings.prefixes.find(p => !p.startsWith("="));
  if (!prefix || prefix.startsWith("=")) return res.status(400).json({error: "Önce ön ek ekleyin."});
  const groupName = `${prefix} ${settings.separator} ${clientName}`;
  const exists = listWorkspaces().some(w => w.whatsappGroupName.toLowerCase() === groupName.toLowerCase());
  if (exists) {
    return res.status(409).json({ error: `'${groupName}' çalışma alanı zaten mevcut.` });
  }

  const id = newId("ws");
  reserveGroupName(groupName);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO workspaces (id, whatsapp_group_name, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?)
  `).run(
    id,
    groupName,
    prefix,
    clientName,
    parsed.data.companyOrRole || "WhatsApp Sohbeti",
    pickColor(clientName),
    now
  );

  upsertProfile({
    workspaceId: id,
    summary: `${clientName} için henüz yeterli mesaj birikmedi; ilk sohbetlerden sonra iletişim profili otomatik çıkarılacak.`,
    tone: "Dengeli ve profesyonel",
    preferredLength: "orta",
    responseSpeed: "normal",
    doList: ["Net ve anlaşılır bir dil kullan"],
    dontList: ["Varsayımda bulunmadan önce kapsamı teyit et"],
    manualNotes: "",
    confidence: 0.4,
    analyzedMessageCount: 0,
    updatedAt: now,
  });

  res.status(201).json({ workspace: getWorkspaceDetail(id) });
});

app.get("/api/workspaces/:id", (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  res.json({ workspace: detail });
});

app.put("/api/workspaces/:id/label", (req, res) => {
  const parsed = z.object({ name: z.string().trim().max(80), role: z.string().trim().max(60).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ad en çok 80, açıklama en çok 60 harf olabilir." });
  if (!labelChat(req.params.id, parsed.data.name, parsed.data.role)) return res.status(404).json({ error: "Sohbet bulunamadı." });
  res.json({ ok: true });
});

/** Sohbette bu ana kadar gelenler halledildi; sonra gelen mesaj yeniden görünür. */
app.put("/api/workspaces/:id/handled", (req, res) => {
  const parsed = z.object({ until: z.iso.datetime({ offset: true }) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Geçersiz zaman." });
  // Halledilen mesaj okunmamış da sayılmaz; yalnız sonra gelenler sayıda kalır.
  const { changes } = db.prepare(`UPDATE workspaces SET handled_at = ?1, unread_count = MIN(unread_count, (
      SELECT COUNT(*) FROM messages WHERE workspace_id = ?2 AND archived = 0 AND direction = 'inbound' AND julianday(sent_at) > julianday(?1)
    )) WHERE id = ?2`).run(parsed.data.until, req.params.id);
  if (!changes) return res.status(404).json({ error: "Sohbet bulunamadı." });
  res.json({ ok: true });
});

app.put("/api/workspaces/:id/important", (req, res) => {
  const parsed = z.object({ important: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Geçersiz istek." });
  const { changes } = db.prepare("UPDATE workspaces SET important = ? WHERE id = ?").run(Number(parsed.data.important), req.params.id);
  if (!changes) return res.status(404).json({ error: "Sohbet bulunamadı." });
  res.json({ ok: true });
});

app.put("/api/workspaces/:id/folder", (req, res) => {
  const parsed = z.object({ folder: z.string().min(1).max(80).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Klasör seçilmedi." });
  res.json({ folder: moveChat(req.params.id, parsed.data.folder) });
});

app.put("/api/workspaces/:id/contact", (req,res)=>{
  const id=req.params.id;
  const contact=z.string().trim().min(1).max(256).nullable().safeParse(req.body?.contact);
  if(!contact.success || !db.prepare("SELECT 1 FROM workspaces WHERE id=?").get(id)) return res.status(400).json({error:"Geçersiz kişi."});
  if(contact.data && !db.prepare("SELECT 1 FROM messages WHERE workspace_id=? AND direction='inbound' AND sender_name=?").get(id,contact.data)){
    return res.status(400).json({error:"Bu grupta bu isimle mesaj bulunamadı."});
  }
  db.prepare("INSERT INTO memory_settings(workspace_id,contact) VALUES(?,?) ON CONFLICT(workspace_id) DO UPDATE SET contact=excluded.contact").run(id,contact.data);
  res.json({ok:true});
});

app.put("/api/workspaces/:id/memory/:message", (req,res)=>{
  const {id,message}=req.params;
  const state=z.enum(["pinned","closed","suggested","task"]).safeParse(req.body?.state);
  const row=db.prepare(`SELECT body,sender_name,sent_at FROM messages LEFT JOIN memory_flags ON message_id=messages.id
    WHERE workspace_id=? AND messages.id=? AND coalesce(state,'')!='failed'`).get(id,message);
  if(!row || !state.success) return res.status(400).json({error:"Mesaj veya işlem geçersiz."});
  if(state.data==="task"){
    db.prepare(`INSERT INTO todos(id,workspace_id,title,priority,completed,source,created_at,message_id)
      SELECT ?,?,?,'normal',0,'manual',?,? WHERE NOT EXISTS (SELECT 1 FROM todos WHERE workspace_id=? AND message_id=?)`)
      .run(newId("todo"),id,readable(String(row.body)).slice(0,240),new Date().toISOString(),message,id,message);
  } else if(state.data==="suggested"){
    db.prepare("DELETE FROM memory_flags WHERE message_id=?").run(message);
  } else {
    db.prepare("INSERT INTO memory_flags(message_id,state) VALUES(?,?) ON CONFLICT(message_id) DO UPDATE SET state=excluded.state").run(message,state.data);
  }
  res.json({ok:true});
});

app.get("/api/workspaces/:id/activity",(req,res)=>{
  const row=db.prepare("SELECT unread_count AS unread,(SELECT COUNT(*) FROM messages WHERE workspace_id=w.id) AS count,(SELECT COUNT(*) FROM files WHERE workspace_id=w.id) AS files FROM workspaces w WHERE id=?").get(req.params.id);
  if(!row)return res.status(404).json({error:"Grup bulunamadı"});
  res.json(row);
});
app.post("/api/workspaces/:id/history",async(req,res)=>{
  try{res.json({note:await whatsappBridge.requestHistory(req.params.id)})}
  catch(e){res.status(409).json({error:(e as Error).message})}
});
app.post("/api/workspaces/:id/archive", multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1}}).single("chat"), (req,res)=>{
  const id=req.params.id;
  const ws=getWorkspaceDetail(id);
  if(!ws||!req.file||req.body.group!==ws.whatsappGroupName) return res.status(400).json({error:"Grup veya dosya geçersiz."});
  const rows=parseExport(req.file.buffer.toString("utf8"));
  if(!rows.length) return res.status(400).json({error:"WhatsApp metni okunamadı."});
  const count=saveArchive(id,rows.map(r=>({...r,out:r.sender===req.body.self})));
  res.json({count});
});
app.post("/api/workspaces/:id/archive/digest",async(req,res)=>{
  const rows=db.prepare("SELECT id, body, sender_name AS sender, sent_at AS time FROM messages WHERE workspace_id=? AND archived=1 AND direction='inbound' ORDER BY sent_at,rowid").all(req.params.id) as Entry[];
  if(!rows.length)return res.status(404).json({error:"Arşivde gelen mesaj yok."});
  res.json(await summarize(rows));
});

// Receipt order is stable even when a delayed message has an older sent_at.
app.post("/api/workspaces/:id/digest", async (req, res) => {
  const id = req.params.id;
  const ws = db.prepare("SELECT unread_count FROM workspaces WHERE id = ?").get(id);
  if (!ws) return res.status(404).json({ error: "Grup bulunamadı." });
  const rows = db.prepare(`
    SELECT id, body, sender_name AS sender, sent_at AS time FROM messages
    WHERE workspace_id = ? AND archived=0 AND direction = 'inbound' ORDER BY rowid DESC LIMIT ?
  `).all(id, ws.unread_count).reverse() as Entry[];
  if (!rows.length) return res.status(409).json({ error: "Okunmamış mesaj kalmadı." });
  res.json(await summarize(rows));
});

app.post("/api/workspaces/:id/read", (req, res) => {
  const id = req.params.id;
  const through = req.body?.through;
  if (typeof through !== "string") return res.status(400).json({ error: "Mesaj seçilmedi." });
  const last = db.prepare(`
    SELECT rowid AS position FROM messages WHERE workspace_id = ? AND id = ? AND archived=0 AND direction = 'inbound'
  `).get(id, through);
  if (!last) return res.status(404).json({ error: "Mesaj bulunamadı." });
  db.prepare(`
    UPDATE workspaces SET unread_count = MIN(unread_count, (
      SELECT COUNT(*) FROM messages WHERE workspace_id = ? AND archived=0 AND direction = 'inbound' AND rowid > ?
    )) WHERE id = ?
  `).run(id, last.position, id);
  res.json({ ok: true });
});

app.delete("/api/workspaces/:id", (req, res) => {
  const chat = db.prepare("SELECT matched_prefix, whatsapp_jid FROM workspaces WHERE id = ?").get(req.params.id);
  const rule = String(chat?.matched_prefix ?? "");
  const info = db.prepare("DELETE FROM workspaces WHERE id = ?").run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  dropEmptyFolders();
  if (rule === "@") whatsappBridge.ignore(String(chat!.whatsapp_jid));
  // Tam ad kuralıyla eklenmiş grubu kaldırmak kuralı da kaldırır; yoksa sonraki mesajda geri gelir.
  if (/^=./.test(rule)) updateSettings({ prefixes: getSettings().prefixes.filter((p) => p !== rule) });
  const wsDir = path.join(UPLOADS_DIR, req.params.id.replace(/[^a-zA-Z0-9_-]/g, ""));
  if (fs.existsSync(wsDir)) fs.rmSync(wsDir, { recursive: true, force: true });
  res.json({ deleted: true });
});

// ---- Messages & AI Draft ----
app.post("/api/workspaces/:id/messages", async (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const schema = z.object({
    body: z.string().trim().min(1).max(4000),
    direction: z.enum(["inbound", "outbound"]).default("outbound"),
    senderName: z.string().trim().min(1).max(100).optional(),
    aiGenerated: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Mesaj metni boş olamaz" });

  const id = newId("msg");
  const sentAt = new Date().toISOString();
  const settings = getSettings();
  const body = parsed.data.body;
  const sender =
    parsed.data.senderName ||
    (parsed.data.direction === "outbound" ? ownName() : detail.clientName);

  let whatsappSent = false;
  let whatsappWarning: string | undefined;
  if (parsed.data.direction === "outbound" && detail.whatsappJid) {
    if (settings.whatsappProvider === "evolution") {
      const result = await evolutionSendText(settings, detail.whatsappJid, body);
      whatsappSent = result.ok;
      if (!result.ok) {
        whatsappWarning = `Mesaj kaydedildi ancak Evolution API'ye gönderilemedi: ${
          result.error || "bilinmeyen hata"
        }`;
      }
    } else {
      try {
        whatsappSent = await whatsappBridge.sendText(detail.whatsappJid, body);
      } catch {
        whatsappSent = false;
      }
      if (!whatsappSent) {
        const waStatus = whatsappBridge.getStatus();
        const reason =
          waStatus.status !== "connected"
            ? "WhatsApp bağlı değil."
            : waStatus.lastError || "Gönderim başarısız oldu.";
        whatsappWarning = `Mesaj kaydedildi ancak WhatsApp'a gönderilemedi: ${reason}`;
      }
    }
  }

  db.prepare(`
    INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    detail.id,
    sender,
    parsed.data.direction,
    body,
    parsed.data.aiGenerated ? 1 : 0,
    sentAt
  );

  if (whatsappWarning) db.prepare("INSERT INTO memory_flags(message_id,state) VALUES(?,'failed')").run(id);
  if (parsed.data.direction==="inbound") db.prepare("UPDATE workspaces SET unread_count=unread_count+1 WHERE id=?").run(detail.id);
  // Cevap gittiyse öncekiler okunmuştur; gitmeyen mesaj sayıyı silmez.
  else if (!whatsappWarning) db.prepare("UPDATE workspaces SET unread_count=0 WHERE id=?").run(detail.id);
  res.status(201).json({
    whatsappSent,
    ...(whatsappWarning ? { whatsappWarning } : {}),
    message: {
      id,
      workspaceId: detail.id,
      senderName: sender,
      direction: parsed.data.direction,
      body,
      aiGenerated: Boolean(parsed.data.aiGenerated),
      sentAt,
    },
  });
});

app.post("/api/workspaces/:id/ai/draft", async (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const instruction = typeof req.body?.instruction === "string" ? req.body.instruction : "";
  const excluded = new Set(detail.memory.filter(m=>m.state==="closed").map(m=>m.messageId));
  const result = await generateReplyDraft({
    memory: detail.memory,
    workspace: {...detail, clientName:detail.contact||detail.clientName},
    profile: detail.profile,
    messages: detail.messages.filter(m=>!m.failed && !excluded.has(m.id)),
    openTodos: detail.todos.filter((t) => !t.completed),
    upcomingEvents: detail.events.filter((e) => !e.completed && Date.parse(e.startsAt)>=Date.now()),
    instruction,
  });
  res.json(result);
});

// ---- AI Communication Profile ----
app.post("/api/workspaces/:id/profile/analyze", async (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const { profile, usedModel } = await analyzeCommunicationProfile(
    detail.id,
    detail.contact || detail.clientName,
    detail.contact ? detail.messages.filter(m=>m.senderName===detail.contact) : detail.messages,
    detail.profile?.manualNotes || ""
  );
  if (!detail.contact) upsertProfile(profile);
  else db.prepare("INSERT INTO contact_profiles(workspace_id,contact,profile) VALUES(?,?,?) ON CONFLICT(workspace_id,contact) DO UPDATE SET profile=excluded.profile").run(detail.id,detail.contact,JSON.stringify(profile));
  res.json({ profile, usedModel });
});

app.put("/api/workspaces/:id/profile", (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const schema = z.object({
    summary: z.string().trim().min(1).max(600).optional(),
    tone: z.string().trim().min(1).max(120).optional(),
    preferredLength: z.enum(["kisa", "orta", "detayli"]).optional(),
    responseSpeed: z.enum(["acil", "normal", "esnek"]).optional(),
    doList: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
    dontList: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
    manualNotes: z.string().max(1000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Profil verisi geçersiz" });

  if(detail.contact && Object.keys(parsed.data).some(k=>k!=="manualNotes")){
    const updated={...detail.profile,...parsed.data,updatedAt:new Date().toISOString()};
    db.prepare("INSERT INTO contact_profiles(workspace_id,contact,notes,profile) VALUES(?,?,?,?) ON CONFLICT(workspace_id,contact) DO UPDATE SET profile=excluded.profile,notes=excluded.notes").run(detail.id,detail.contact,updated.manualNotes??"",JSON.stringify(updated));
    return res.json({profile:updated});
  }
  if(detail.contact && Object.keys(parsed.data).every(k=>k==="manualNotes")){
    db.prepare("INSERT INTO contact_profiles(workspace_id,contact,notes) VALUES(?,?,?) ON CONFLICT(workspace_id,contact) DO UPDATE SET notes=excluded.notes").run(detail.id,detail.contact,parsed.data.manualNotes??"");
    return res.json({profile:{...detail.profile,...parsed.data}});
  }
  if(Object.keys(parsed.data).some(k=>k!=="manualNotes")) db.prepare("INSERT INTO memory_settings(workspace_id,manual) VALUES(?,1) ON CONFLICT(workspace_id) DO UPDATE SET manual=1").run(detail.id);
  const current = detail.profile || {
    workspaceId: detail.id,
    summary: "",
    tone: "Dengeli",
    preferredLength: "orta" as const,
    responseSpeed: "normal" as const,
    doList: [],
    dontList: [],
    manualNotes: "",
    confidence: 0.8,
    analyzedMessageCount: detail.messages.length,
    updatedAt: new Date().toISOString(),
  };

  const next = upsertProfile({
    ...current,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  });
  res.json({ profile: next });
});

// ---- Todos ----
const dueDate = z.string().trim().max(40).refine((v) => !Number.isNaN(Date.parse(v))).nullable();

app.post("/api/workspaces/:id/todos", (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const schema = z.object({
    title: z.string().trim().min(1).max(240),
    details: z.string().trim().max(1000).optional(),
    priority: z.enum(["yuksek", "normal", "dusuk"]).default("normal"),
    dueDate: dueDate.optional(),
    messageId: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Ne yapılacağını yaz." });
  const messageId = parsed.data.messageId ?? null;
  if (messageId && !detail.messages.some((m) => m.id === messageId)) return res.status(400).json({ error: "Mesaj bu sohbette bulunamadı." });

  const id = newId("todo");
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO todos (id, workspace_id, title, details, priority, due_date, completed, source, created_at, message_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, 'manual', ?, ?)
  `).run(id, detail.id, parsed.data.title, parsed.data.details || "", parsed.data.priority, parsed.data.dueDate || null, now, messageId);
  res.status(201).json({ todo: toTodo(db.prepare("SELECT * FROM todos WHERE id = ?").get(id)!) });
});

app.get("/api/todos", (_req, res) => { res.json({ tasks: listTasks() }); });

app.post("/api/workspaces/:id/todos/extract", async (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const closed = new Set(detail.memory.filter(m=>m.state==="closed").map(m=>m.messageId));
  const { items, usedModel } = await extractTodosFromChat(
    detail.clientName,
    detail.messages.filter(m=>!m.failed&&!closed.has(m.id)),
    detail.todos
  );
  const created = [];
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO todos (id, workspace_id, title, details, priority, due_date, completed, source, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, 0, 'ai_chat', ?)
  `);
  const known = new Set((db.prepare("SELECT title FROM todos WHERE workspace_id=?").all(detail.id)).map(t=>String(t.title).trim().toLocaleLowerCase("tr")));
  for (const item of items) {
    const key=item.title.trim().toLocaleLowerCase("tr");
    if(!key || known.has(key))continue;
    known.add(key);
    const id = newId("todo");
    stmt.run(id, detail.id, item.title, item.details, item.priority, now);
    created.push({
      id,
      workspaceId: detail.id,
      title: item.title,
      details: item.details,
      priority: item.priority,
      dueDate: null,
      completed: false,
      status: "open" as const,
      source: "ai_chat" as const,
      createdAt: now,
    });
  }
  res.status(201).json({ created, usedModel });
});

app.patch("/api/todos/:todoId", (req, res) => {
  const row = db.prepare("SELECT * FROM todos WHERE id = ?").get(req.params.todoId) as Record<string, unknown> | undefined;
  if (!row) return res.status(404).json({ error: "Görev bulunamadı" });
  const schema = z.object({
    completed: z.boolean().optional(),
    status: z.enum(["open", "doing", "done"]).optional(),
    title: z.string().trim().min(1).max(240).optional(),
    priority: z.enum(["yuksek", "normal", "dusuk"]).optional(),
    dueDate: dueDate.optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Kaydedilemedi, alanları kontrol et." });
  const p = parsed.data;
  const before = String(row.status);
  const status = p.status ?? (p.completed === undefined ? before : p.completed ? "done" : before === "done" ? "open" : before);
  const title = p.title ?? String(row.title);
  db.prepare("UPDATE todos SET status = ?, completed = ?, title = ?, priority = ?, due_date = ? WHERE id = ?")
    .run(status, Number(status === "done"), title, p.priority ?? String(row.priority), p.dueDate === undefined ? (row.due_date as string | null) : p.dueDate, req.params.todoId);
  res.json({ ok: true, id: req.params.todoId, completed: status === "done", status, title });
});

app.delete("/api/todos/:todoId", (req, res) => {
  const info = db.prepare("DELETE FROM todos WHERE id = ?").run(req.params.todoId);
  if (info.changes === 0) return res.status(404).json({ error: "Görev bulunamadı" });
  res.json({ deleted: true });
});

// ---- Calendar Events ----
app.post("/api/workspaces/:id/events", (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  const schema = z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(1000).optional(),
    startsAt: z
      .string()
      .min(8)
      .refine((value) => !Number.isNaN(Date.parse(value)), {
        message: "Geçerli bir tarih girin",
      }),
    eventType: z.enum(["toplanti", "teslim", "hatirlatma"]).default("toplanti"),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Etkinlik başlığı ve tarihi gerekli" });

  const id = newId("evt");
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO calendar_events (id, workspace_id, title, description, starts_at, ends_at, event_type, completed, created_at)
    VALUES (?, ?, ?, ?, ?, NULL, ?, 0, ?)
  `).run(
    id,
    detail.id,
    parsed.data.title,
    parsed.data.description || "",
    parsed.data.startsAt,
    parsed.data.eventType,
    now
  );
  res.status(201).json({
    event: {
      id,
      workspaceId: detail.id,
      title: parsed.data.title,
      description: parsed.data.description || "",
      startsAt: parsed.data.startsAt,
      endsAt: null,
      eventType: parsed.data.eventType,
      completed: false,
      createdAt: now,
    },
  });
});

app.patch("/api/events/:eventId", (req, res) => {
  const row = db.prepare("SELECT * FROM calendar_events WHERE id = ?").get(req.params.eventId) as Record<string, unknown> | undefined;
  if (!row) return res.status(404).json({ error: "Etkinlik bulunamadı" });
  const schema = z.object({ completed: z.boolean().optional() });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: "Etkinlik verisi geçersiz" });
  const completed =
    typeof parsed.data.completed === "boolean" ? (parsed.data.completed ? 1 : 0) : Number(row.completed);
  db.prepare("UPDATE calendar_events SET completed = ? WHERE id = ?").run(completed, req.params.eventId);
  res.json({ ok: true, id: req.params.eventId, completed: Boolean(completed) });
});

app.delete("/api/events/:eventId", (req, res) => {
  const info = db.prepare("DELETE FROM calendar_events WHERE id = ?").run(req.params.eventId);
  if (info.changes === 0) return res.status(404).json({ error: "Etkinlik bulunamadı" });
  res.json({ deleted: true });
});

// ---- Files ----
function requireWorkspace(req: express.Request, res: express.Response, next: express.NextFunction) {
  const id = String(req.params.id ?? "");
  const row = db.prepare("SELECT id FROM workspaces WHERE id = ?").get(id);
  if (!row) {
    res.status(404).json({ error: "Çalışma alanı bulunamadı" });
    return;
  }
  next();
}

app.post("/api/workspaces/:id/files", requireWorkspace, upload.single("file"), (req, res) => {
  const detail = getWorkspaceDetail(req.params.id);
  if (!detail) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    return res.status(404).json({ error: "Çalışma alanı bulunamadı" });
  }
  if (!req.file) return res.status(400).json({ error: "Yüklenecek dosya seçilmedi" });

  const id = newId("fil");
  const now = new Date().toISOString();
  const originalName = normalizeUploadName(req.file.originalname);
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 300) : "";
  const uploadedBy =
    typeof req.body?.uploadedBy === "string" && req.body.uploadedBy.trim()
      ? req.body.uploadedBy.trim().slice(0, 80)
      : ownName();

  db.prepare(`
    INSERT INTO files (id, workspace_id, original_name, stored_name, mime_type, size_bytes, uploaded_by, source, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'upload', ?, ?)
  `).run(
    id,
    detail.id,
    originalName,
    req.file.filename,
    req.file.mimetype || "application/octet-stream",
    req.file.size,
    uploadedBy,
    note,
    now
  );

  res.status(201).json({
    file: {
      id,
      workspaceId: detail.id,
      originalName,
      mimeType: req.file.mimetype || "application/octet-stream",
      sizeBytes: req.file.size,
      uploadedBy,
      source: "upload",
      note,
      createdAt: now,
    },
  });
});

app.get("/api/media", (_req, res) => { res.json({ files: listMedia() }); });

app.get("/api/files/:fileId/download", (req, res) => {
  const row = db.prepare("SELECT * FROM files WHERE id = ?").get(req.params.fileId) as Record<string, unknown> | undefined;
  if (!row) return res.status(404).json({ error: "Dosya bulunamadı" });
  const wsId = String(row.workspace_id).replace(/[^a-zA-Z0-9_-]/g, "");
  const stored = path.basename(String(row.stored_name));
  const fullPath = path.resolve(UPLOADS_DIR, wsId, stored);
  if (!fullPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ error: "Dosya diskte bulunamadı" });
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  // Kök verilmezse uygulama ".t3" gibi gizli bir klasörün altındayken Express dosyayı bulamaz.
  res.download(stored, path.basename(String(row.original_name)), { root: path.dirname(fullPath) });
});

/** Fotoğraf, video ve ses sayfanın içinde açılır; başka tür yalnız indirilebilir. */
app.get("/api/files/:fileId/view", (req, res) => {
  const row = db.prepare("SELECT workspace_id, stored_name, mime_type FROM files WHERE id = ?").get(req.params.fileId);
  const mime = String(row?.mime_type ?? "");
  if (!row || !Object.hasOwn(VIEWABLE, mime)) return res.status(404).json({ error: "Burada açılamaz." });
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Content-Type", mime);
  res.sendFile(path.basename(String(row.stored_name)), { root: path.join(UPLOADS_DIR, String(row.workspace_id).replace(/[^a-zA-Z0-9_-]/g, "")) }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: "Dosya diskte bulunamadı" });
  });
});

app.delete("/api/files/:fileId", (req, res) => {
  const row = db.prepare("SELECT * FROM files WHERE id = ?").get(req.params.fileId) as Record<string, unknown> | undefined;
  if (!row) return res.status(404).json({ error: "Dosya bulunamadı" });
  const wsId = String(row.workspace_id).replace(/[^a-zA-Z0-9_-]/g, "");
  const stored = path.basename(String(row.stored_name));
  const fullPath = path.resolve(UPLOADS_DIR, wsId, stored);
  if (fullPath.startsWith(path.resolve(UPLOADS_DIR) + path.sep) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
  db.prepare("DELETE FROM files WHERE id = ?").run(req.params.fileId);
  res.json({ deleted: true });
});

// ---- Companies ----
app.use("/api/companies", companyRoutes);
app.use("/api/order", orderRoutes);
app.use("/api/push", pushRoutes);

// ---- Unknown API routes ----
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API ucu bulunamadı" });
});

// ---- Serve Built Frontend ----
const CLIENT_DIST = path.resolve(process.cwd(), "dist", "client");
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get("/{*splat}", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(CLIENT_DIST, "index.html"));
  });
}

// ---- JSON Error Handler ----
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const rawMessage = err instanceof Error ? err.message : "Beklenmeyen sunucu hatası";
  let status = 500;
  if (err instanceof multer.MulterError) {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
  } else if (err && typeof err === "object") {
    const candidate = (err as { status?: unknown; statusCode?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode;
    if (typeof candidate === "number" && candidate >= 400 && candidate < 500) {
      status = candidate;
    }
  }
  const message =
    status === 413
      ? "Dosya boyutu 20 MB sınırını aşıyor."
      : status === 400 && rawMessage.toLowerCase().includes("json")
        ? "Geçersiz JSON gövdesi."
        : rawMessage;
  res.status(status).json({ error: message });
});
