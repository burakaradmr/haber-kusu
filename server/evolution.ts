import type { AppSettings } from "../shared/types.js";
import type { DiscoveredGroup } from "./groups.js";

export type EvolutionSettings = Pick<
  AppSettings,
  "evolutionBaseUrl" | "evolutionInstance" | "evolutionApiKey"
>;

export interface EvolutionInboundMessage {
  jid: string;
  senderName: string;
  body: string;
  messageId?: string;
  timestamp?: string;
}

export type EvolutionWebhookParse =
  | { kind: "message"; message: EvolutionInboundMessage }
  | { kind: "ignored"; reason: string };

const REQUEST_TIMEOUT_MS = 15_000;
const GROUP_CACHE_TTL_MS = 60_000;

let groupCache: {
  key: string;
  fetchedAt: number;
  groups: DiscoveredGroup[];
} | null = null;

export function clearEvolutionGroupCache(): void {
  groupCache = null;
}

function normalizeBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function isEvolutionConfigured(settings: EvolutionSettings): boolean {
  return Boolean(normalizeBaseUrl(settings.evolutionBaseUrl) && settings.evolutionInstance.trim());
}

function settingsKey(settings: EvolutionSettings): string {
  return `${normalizeBaseUrl(settings.evolutionBaseUrl)}|${settings.evolutionInstance.trim()}`;
}

async function evolutionRequest(
  settings: EvolutionSettings,
  urlPath: string,
  init: RequestInit = {}
): Promise<unknown> {
  const baseUrl = normalizeBaseUrl(settings.evolutionBaseUrl);
  const instance = settings.evolutionInstance.trim();
  if (!baseUrl || !instance) {
    throw new Error("Evolution API adresi ve instance adı ayarlanmalı.");
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new Error("Evolution API adresi http:// veya https:// ile başlamalı.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(settings.evolutionApiKey.trim() ? { apikey: settings.evolutionApiKey.trim() } : {}),
      ...((init.headers as Record<string, string> | undefined) || {}),
    };
    const res = await fetch(`${baseUrl}${urlPath}`, { ...init, headers, signal: controller.signal });
    const raw = await res.text();
    if (!res.ok) {
      const detail = raw.trim().slice(0, 180);
      throw new Error(`Evolution API hatası (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    if (!raw.trim()) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Evolution API isteği zaman aşımına uğradı.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseGroupList(data: unknown): DiscoveredGroup[] {
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { groups?: unknown[] }).groups)
      ? ((data as { groups: unknown[] }).groups)
      : [];
  const groups: DiscoveredGroup[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const jid = String(row.id ?? row.jid ?? "").trim();
    const subject = String(row.subject ?? row.name ?? "").trim();
    if (!jid || !subject) continue;
    const size = Number(row.size ?? row.participantsCount ?? 0);
    groups.push({
      jid,
      subject,
      participantCount: Number.isFinite(size) && size > 0 ? size : undefined,
    });
  }
  return groups;
}

export async function evolutionListGroups(
  settings: EvolutionSettings,
  options: { fresh?: boolean } = {}
): Promise<DiscoveredGroup[]> {
  const key = settingsKey(settings);
  if (!options.fresh && groupCache && groupCache.key === key) {
    if (Date.now() - groupCache.fetchedAt < GROUP_CACHE_TTL_MS) {
      return groupCache.groups;
    }
  }
  const instance = settings.evolutionInstance.trim();
  const data = await evolutionRequest(
    settings,
    `/group/fetchAllGroups/${encodeURIComponent(instance)}?getParticipants=false`
  );
  const groups = parseGroupList(data);
  groupCache = { key, fetchedAt: Date.now(), groups };
  return groups;
}

export async function evolutionResolveGroupSubject(
  settings: EvolutionSettings,
  jid: string
): Promise<string | null> {
  const groups = await evolutionListGroups(settings);
  const found = groups.find((g) => g.jid === jid);
  return found ? found.subject : null;
}

export async function evolutionSendText(
  settings: EvolutionSettings,
  jid: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isEvolutionConfigured(settings)) {
    return { ok: false, error: "Evolution API adresi ve instance adı ayarlanmamış." };
  }
  const instance = settings.evolutionInstance.trim();
  const number = jid.endsWith("@g.us") ? jid : jid.split("@")[0].split(":")[0];
  try {
    await evolutionRequest(settings, `/message/sendText/${encodeURIComponent(instance)}`, {
      method: "POST",
      body: JSON.stringify({ number, text }),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Evolution API'ye gönderilemedi." };
  }
}

function extractMessageBody(message: Record<string, unknown>): string {
  const conversation = message.conversation;
  if (typeof conversation === "string" && conversation.trim()) return conversation;
  const extended = message.extendedTextMessage as { text?: string } | undefined;
  if (extended?.text?.trim()) return extended.text;
  const image = message.imageMessage as { caption?: string } | undefined;
  if (image?.caption?.trim()) return `[Görsel] ${image.caption}`;
  if (image) return "[Görsel eki]";
  const documentMessage = message.documentMessage as { fileName?: string } | undefined;
  if (documentMessage?.fileName) return `[Dosya] ${documentMessage.fileName}`;
  if (documentMessage) return "[Dosya eki]";
  const video = message.videoMessage as { caption?: string } | undefined;
  if (video?.caption?.trim()) return `[Video] ${video.caption}`;
  if (video) return "[Video eki]";
  if (message.audioMessage) return "[Sesli mesaj]";
  return "";
}

export function isEvolutionWebhookPayload(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const root = body as Record<string, unknown>;
  const data = root.data;
  if (!data || typeof data !== "object") return false;
  if (typeof root.event === "string") return true;
  const key = (data as Record<string, unknown>).key;
  return Boolean(key && typeof key === "object");
}

export function extractEvolutionMessage(payload: unknown): EvolutionWebhookParse {
  if (!payload || typeof payload !== "object") {
    return { kind: "ignored", reason: "Geçersiz Evolution webhook yükü." };
  }
  const root = payload as Record<string, unknown>;
  const event = typeof root.event === "string" ? root.event.toLowerCase() : "";
  if (
    event &&
    !event.includes("messages.upsert") &&
    event !== "message" &&
    event !== "messages.set"
  ) {
    return { kind: "ignored", reason: `'${event}' olayı mesaj içermiyor; yok sayıldı.` };
  }

  const data = (root.data && typeof root.data === "object" ? root.data : root) as Record<string, unknown>;
  const key = (data.key && typeof data.key === "object" ? data.key : {}) as Record<string, unknown>;
  const jid = typeof key.remoteJid === "string" ? key.remoteJid.trim() : "";
  if (!jid) return { kind: "ignored", reason: "Mesajda sohbet kimliği (remoteJid) yok." };
  if (jid === "status@broadcast" || jid.endsWith("@newsletter")) {
    return { kind: "ignored", reason: "Durum/haber bülteni mesajları alınmaz." };
  }
  if (key.fromMe === true) {
    return { kind: "ignored", reason: "Kendi gönderdiğimiz mesajın yankısı yok sayıldı." };
  }

  const message = (data.message && typeof data.message === "object"
    ? data.message
    : {}) as Record<string, unknown>;
  const body = extractMessageBody(message).trim();
  if (!body) return { kind: "ignored", reason: "Mesaj metni boş veya desteklenmeyen türde." };

  const participant = typeof key.participant === "string" ? key.participant : "";
  const pushName = typeof data.pushName === "string" ? data.pushName.trim() : "";
  const senderName =
    pushName || participant.split("@")[0].split(":")[0] || jid.split("@")[0].split(":")[0] || "WhatsApp";

  const tsRaw = Number(data.messageTimestamp ?? 0);
  const tsMs = Number.isFinite(tsRaw) && tsRaw > 0 ? (tsRaw < 1e12 ? tsRaw * 1000 : tsRaw) : 0;
  const timestamp = tsMs > 0 ? new Date(tsMs).toISOString() : undefined;

  return {
    kind: "message",
    message: {
      jid,
      senderName: senderName.slice(0, 120),
      body: body.slice(0, 4000),
      messageId: typeof key.id === "string" ? key.id : undefined,
      timestamp,
    },
  };
}