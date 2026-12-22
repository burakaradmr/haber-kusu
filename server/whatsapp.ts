import {UnreadHistory,messageId} from "./history.js";
import {rememberAnchor,storeRequestedPage} from "./archive.js";
import fs from "node:fs";
import path from "node:path";
import pino from "pino";
import QRCode from "qrcode";
import makeWASocket, {
  Browsers, normalizeMessageContent,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
  proto,
} from "@whiskeysockets/baileys";
import type { WhatsAppBridgeStatus, WhatsAppChat } from "../shared/types.js";
import { ChatDirectory, findPicked, followChat, ignoreChat, isGroup, isIgnored, isPerson, unignoreChat } from "./chats.js";
import { DATA_DIR, findGroupWorkspace, db, getSettings, logFilteredChat, newId, ownName } from "./db.js";
import { evaluateChatName } from "./filter.js";
import { saveMedia } from "./media.js";
import { pickColor, syncDiscoveredGroups } from "./groups.js";
import { linkLost, linkOk, notifyMessage } from "./push.js";

const AUTH_DIR = path.join(DATA_DIR, "wa-auth");

// Dakikada en fazla 12 giden mesaj + 403/463 acil fren (berber-1 köprüsüyle aynı koruma)
const MAX_OUTBOUND_PER_MIN = 12;
const EMERGENCY_PAUSE_MS = 30 * 60_000;


export function normalizePairingPhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "").replace(/^00/, "").replace(/^900(?=5\d{9}$)/, "90");
  if (!digits) return null;
  const normalized =
    digits.length === 10
      ? `90${digits}`
      : digits.length === 11 && digits.startsWith("0")
        ? `9${digits}`
        : digits;
  if (normalized.startsWith("90") && normalized.length !== 12) return null;
  return /^[1-9]\d{10,14}$/.test(normalized) ? normalized : null;
}

function hasLinkedSession(): boolean {
  try {
    const creds = JSON.parse(fs.readFileSync(path.join(AUTH_DIR, "creds.json"), "utf8"));
    return Boolean(creds.me?.id && (creds.account || creds.registered));
  } catch {
    return false;
  }
}

function cleanAuthDir(): void {
  fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
  for (const entry of fs.readdirSync(AUTH_DIR)) {
    fs.rmSync(path.join(AUTH_DIR, entry), { recursive: true, force: true });
  }
}

export function extractMessageText(msg: WAMessage): string {
  const m = normalizeMessageContent(msg.message);
  if (!m) return "";
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage?.caption) return `[Görsel] ${m.imageMessage.caption}`;
  if (m.imageMessage) return "[Görsel eki]";
  if (m.documentMessage?.fileName) return `[Dosya] ${m.documentMessage.fileName}`;
  if (m.documentMessage) return "[Dosya eki]";
  if (m.videoMessage?.caption) return `[Video] ${m.videoMessage.caption}`;
  if (m.videoMessage) return "[Video eki]";
  if (m.audioMessage) return "[Sesli mesaj]";
  if (m.ptvMessage) return "[Video mesajı]";
  if (m.stickerMessage) return "[Çıkartma]";
  if (m.locationMessage || m.liveLocationMessage) return "[Konum]";
  if (m.contactMessage) return `[Kişi kartı] ${m.contactMessage.displayName ?? ""}`.trim();
  if (m.contactsArrayMessage) return "[Kişi kartları]";
  const poll = m.pollCreationMessage ?? m.pollCreationMessageV2 ?? m.pollCreationMessageV3;
  if (poll) return `[Anket] ${poll.name ?? ""}`.trim();
  return "";
}

class WhatsAppBridge {
  private sock: WASocket | null = null;
  private status: WhatsAppBridgeStatus["status"] = "disconnected";
  private qrDataUrl: string | null = null;
  private pairingCode: string | null = null;
  private phoneNumber: string | null = null;
  private pushName: string | null = null;
  private lastError: string | null = null;
  private history = new UnreadHistory();
  private syncedGroupCount = 0;

  private groupSubjectCache = new Map<string, string>();
  private contactNameCache = new Map<string, string>();
  private directory = new ChatDirectory();
  private namesLoaded: Promise<void> | null = null;
  // E2E retry'lar için son 500 mesajlık hafif bellek önbelleği
  private messageCache = new Map<string, proto.IMessage>();
  // UI'dan gönderilen veya az önce işlenen mesajların yinelenmesini önler
  private handledMessageIds = new Set<string>();

  private outboundTimestamps: number[] = [];
  private emergencyPausedUntil = 0;

  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private starting = false;
  private intentionalDisconnect = false;
  private pairingPhone: string | null = null;
  private pairingRequested = false;

  private rememberMessage(id?: string | null, message?: proto.IMessage | null): void {
    if (!id || !message) return;
    this.messageCache.set(id, message);
    if (this.messageCache.size > 500) {
      const firstKey = this.messageCache.keys().next().value;
      if (firstKey) this.messageCache.delete(firstKey);
    }
  }

  private markMessageHandled(id?: string | null): boolean {
    if (!id) return true;
    if (this.handledMessageIds.has(id)) return false;
    this.handledMessageIds.add(id);
    if (this.handledMessageIds.size > 1000) {
      const firstKey = this.handledMessageIds.values().next().value;
      if (firstKey) this.handledMessageIds.delete(firstKey);
    }
    return true;
  }

  private rememberContactName(jid?: string | null, name?: string | null): void {
    if (!jid || !name?.trim()) return;
    if (this.contactNameCache.size >= 1000) {
      const firstKey = this.contactNameCache.keys().next().value;
      if (firstKey) this.contactNameCache.delete(firstKey);
    }
    this.contactNameCache.set(jid, name.trim().slice(0, 120));
  }

  private canSendNow(): boolean {
    const now = Date.now();
    if (now < this.emergencyPausedUntil) return false;
    while (this.outboundTimestamps.length > 0 && now - this.outboundTimestamps[0] > 60_000) {
      this.outboundTimestamps.shift();
    }
    return this.outboundTimestamps.length < MAX_OUTBOUND_PER_MIN;
  }

  private recordOutbound(): void {
    this.outboundTimestamps.push(Date.now());
  }

  getStatus(): WhatsAppBridgeStatus {
    const hasSavedSession = this.status !== "logged_out" && hasLinkedSession();
    return {
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      pairingCode: this.pairingCode,
      phoneNumber: this.phoneNumber,
      pushName: this.pushName,
      lastError: this.lastError,
      history: {received:this.history.received, imported:this.history.imported, missing:this.history.missing},
      syncedGroupCount: this.syncedGroupCount,
      hasSavedSession,
    };
  }

  autoConnectIfSaved(): void {
    if (hasLinkedSession()) {
      void this.connect();
    }
  }

  async connect(phone?: string): Promise<WhatsAppBridgeStatus> {
    // Do not discard a linked device when a stale UI submits a new pairing request.
    const normalizedPhone = this.status !== "logged_out" && hasLinkedSession()
      ? null : normalizePairingPhone(phone);

    // Zaten bağlı bir oturumu ikinci bir soketle bozmamak için erken dön
    if (this.status === "connected") {
      return this.getStatus();
    }

    if (normalizedPhone) {
      // Telefon koduyla eşleşme her zaman temiz bir oturumla başlar
      if (this.sock) {
        try {
          this.sock.end(undefined);
        } catch {
          // ignore
        }
        this.sock = null;
      }
      cleanAuthDir();
      this.pairingPhone = normalizedPhone;
      this.pairingRequested = false;
      this.starting = false;
    } else if (this.status === "logged_out") {
      cleanAuthDir();
      this.pairingPhone = null;
      this.pairingRequested = false;
    } else if (this.starting && !normalizedPhone) {
      return this.getStatus();
    } else if (this.sock && (this.status === "connecting" || this.status === "qr" || this.status === "code")) {
      // QR yenileme / mevcut aktif eşleşme akışı
      return this.getStatus();
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.starting = true;
    this.intentionalDisconnect = false;
    this.status = "connecting";
    this.lastError = null;
    this.qrDataUrl = null;
    this.pairingCode = null;

    try {
      fs.mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      const { version } = await fetchLatestBaileysVersion().catch(() => ({
        version: [2, 3000, 1015901307] as [number, number, number],
      }));

      const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: "silent" }),
        browser: Browsers.macOS(normalizedPhone ? "Chrome" : "Desktop"),
        syncFullHistory: true,
        shouldSyncHistoryMessage: () => true,
        markOnlineOnConnect: false,
        // Uygulamadan gönderilenleri mesaj ucu zaten kaydediyor; ikinci kez gelmesin.
        emitOwnEvents: false,
        getMessage: async (key) => (key?.id ? this.messageCache.get(key.id) : undefined),
      });

      this.sock = sock;
      this.namesLoaded = null;
      this.refreshNames = async () => {
        // Kayıtlı adlar yalnız ilk eşleşmede gelir; seçim ekranı için bu listeyi baştan isteriz.
        await state.keys.set({ "app-state-sync-version": { critical_unblock_low: null } });
        await sock.resyncAppState(["critical_unblock_low"], true);
      };
      sock.ev.on("creds.update", saveCreds);

      sock.ev.on("groups.update", (updates) => {
        if (this.sock !== sock) return;
        for (const { id, subject } of updates) {
          if (!id || !subject) continue;
          this.groupSubjectCache.set(id, subject);
          this.directory.group(id, subject);
          syncDiscoveredGroups([{ jid: id, subject }], getSettings());
        }
      });

      sock.ev.on("contacts.update", (contacts) => {
        for (const contact of contacts) {
          this.rememberContactName(contact.id, contact.notify);
          this.directory.contact(contact);
        }
      });

      sock.ev.on("contacts.upsert", (contacts) => {
        if (this.sock !== sock) return;
        for (const contact of contacts) this.directory.contact(contact);
      });

      sock.ev.on("lid-mapping.update", ({ lid, pn }) => {
        if (this.sock === sock) this.directory.link(lid, pn);
      });

      sock.ev.on("connection.update", async (update) => {
        // Eski bir soketten gecikmeli gelen olayların yeni oturumu bozmasını engelle
        if (this.sock !== sock) return;
        const { connection, lastDisconnect, qr } = update;

        if (qr && this.pairingPhone && !state.creds.registered) {
          if (!this.pairingRequested) {
            this.pairingRequested = true;
            try {
              const code = await sock.requestPairingCode(this.pairingPhone);
              if (this.sock !== sock) return;
              this.status = "code";
              this.pairingCode = code;
              this.qrDataUrl = null;
              this.lastError = null;
            } catch (err) {
              if (this.sock !== sock) return;
              const reason = err instanceof Error ? err.message : "";
              this.sock = null;
              this.pairingPhone = null;
              this.pairingRequested = false;
              this.pairingCode = null;
              this.status = "disconnected";
              this.lastError = reason.includes("bad-request")
                ? "WhatsApp isteği reddetti (bad-request). Numarayı 5 ile başlayan 10 hane olarak kontrol et. Tekrar reddedilirse başka bir ekrandan QR ile bağlan."
                : reason.includes("rate-overlimit")
                  ? "WhatsApp deneme sınırına ulaştı. Daha sonra tekrar dene."
                  : "Eşleşme kodu alınamadı. Bağlantını kontrol et.";
              sock.end(undefined);
            }
          }
        } else if (qr) {
          this.status = "qr";
          this.pairingCode = null;
          this.lastError = null;
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: { dark: "#1F1D1A", light: "#FFFFFF" },
            });
          } catch {
            this.qrDataUrl = null;
          }
        }

        if (connection === "open") {
          this.reconnectAttempt = 0;
          this.pairingPhone = null;
          this.pairingRequested = false;
          this.status = "connected";
          linkOk();
          this.qrDataUrl = null;
          this.pairingCode = null;
          this.lastError = null;
          const userId = sock.user?.id || "";
          this.phoneNumber = userId.split(":")[0]?.split("@")[0] || null;
          this.pushName = sock.user?.name || null;
          void this.syncGroups().catch(() => {});
        }

        if (connection === "close") {
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
          const loggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
          const restartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;
          this.sock = null;
          this.qrDataUrl = null;
          this.pairingCode = null;

          if (this.intentionalDisconnect) {
            this.status = "disconnected";
            this.pairingCode = null;
            return;
          }

          if (loggedOut) {
            this.status = "logged_out";
            this.phoneNumber = null;
            this.pushName = null;
            this.pairingCode = null;
            this.pairingPhone = null;
            this.pairingRequested = false;
            linkLost(true);
            this.lastError = "WhatsApp oturumu telefondan kapatıldı. Yeniden QR veya telefon kodu ile eşleştirin.";
            return;
          }

          if (restartRequired) {
            // QR/kod taramasından hemen sonra WhatsApp 515 ile temiz yeniden bağlanma ister
            this.status = "connecting";
            void this.connect();
            return;
          }

          linkLost();
          this.reconnectAttempt += 1;
          const delay = Math.min(30_000, 2000 * 2 ** (this.reconnectAttempt - 1));
          this.status = "connecting";
          this.lastError = `Bağlantı yenileniyor (${statusCode ?? "ağ"})...`;
          this.reconnectTimer = setTimeout(() => {
            void this.connect();
          }, delay);
        }
      });

      const history = this.history = new UnreadHistory();
      sock.ev.on("messaging-history.set", async (event) => {
        if(this.sock !== sock) return;
        for (const m of event.lidPnMappings ?? []) this.directory.link(m.lid, m.pn);
        for (const c of event.contacts) this.directory.contact(c);
        for (const c of event.chats)
          if (c.id && isPerson(c.id) && c.conversationTimestamp) this.directory.seen(c.id, Number(c.conversationTimestamp) * 1000);
        try {
          for (const chat of event.chats) {
            if (!chat.id?.endsWith("@g.us") || !chat.unreadCount || chat.name || chat.displayName || this.groupSubjectCache.has(chat.id)) continue;
            await this.resolveChatName(chat.id);
            if (this.sock !== sock) return;
          }
          await history.ingest(event,this.groupSubjectCache,extractMessageText,sock.fetchMessageHistory);
          if (event.syncType === proto.HistorySync.HistorySyncType.ON_DEMAND) {
            for(const jid of new Set(event.messages.map(m=>m.key.remoteJid))){
              if(!jid)continue;
              const picked=findPicked(await this.identities(jid));
              if(picked){
                if(db.prepare("SELECT 1 FROM history_cursor WHERE workspace_id=? AND requested>1").get(picked.id))
                  storeRequestedPage(picked.id,picked.jid,event.messages.filter(m=>m.key.remoteJid===jid),extractMessageText,isGroup(jid)?undefined:picked.name);
                continue;
              }
              if(!isGroup(jid))continue;
              const row=db.prepare("SELECT w.id,whatsapp_group_name FROM workspaces w JOIN history_cursor h ON w.id=h.workspace_id WHERE w.whatsapp_jid=? AND h.requested>1").get(jid);
              if(row && evaluateChatName(this.groupSubjectCache.get(jid)||String(row.whatsapp_group_name),getSettings()).matched)
                storeRequestedPage(String(row.id),jid,event.messages,extractMessageText);
            }
          }
        } catch {
          if(this.sock === sock) this.lastError = "Geçmiş aktarımı tamamlanamadı. Bazı mesajlar eksik olabilir.";
        }
      });

      sock.ev.on("messages.upsert", async ({ messages, type }) => {
        if (this.sock !== sock) return;
        // "append": uygulama kapalıyken gelen mesajlar. Bunlar da kaydedilir, yoksa her yeniden başlatmada kaybolurlar.
        if (type !== "notify" && type !== "append") return;
        for (const msg of messages) {
          await this.handleIncomingMessage(msg).catch(() => {});
        }
      });

      return this.getStatus();
    } catch (err) {
      this.status = "error";
      this.lastError = err instanceof Error ? err.message : "WhatsApp başlatılamadı";
      this.sock = null;
      return this.getStatus();
    } finally {
      this.starting = false;
    }
  }

  async disconnect(): Promise<WhatsAppBridgeStatus> {
    linkOk();
    this.intentionalDisconnect = true;
    this.pairingPhone = null;
    this.pairingRequested = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // ignore
      }
      this.sock = null;
    }
    this.status = "disconnected";
    this.qrDataUrl = null;
    this.pairingCode = null;
    return this.getStatus();
  }

  async logout(): Promise<WhatsAppBridgeStatus> {
    linkOk();
    this.intentionalDisconnect = true;
    this.pairingPhone = null;
    this.pairingRequested = false;
    this.reconnectAttempt = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        try {
          this.sock.end(undefined);
        } catch {
          // ignore
        }
      }
      this.sock = null;
    }
    cleanAuthDir();
    this.status = "disconnected";
    this.qrDataUrl = null;
    this.pairingCode = null;
    this.phoneNumber = null;
    this.pushName = null;
    this.lastError = null;
    this.syncedGroupCount = 0;
    this.groupSubjectCache.clear();
    this.directory.clear();
    this.namesLoaded = null;
    return this.getStatus();
  }

  async requestHistory(id:string) {
    const row=db.prepare("SELECT w.whatsapp_jid,w.whatsapp_group_name,h.anchor,h.stamp,h.requested FROM workspaces w LEFT JOIN history_cursor h ON h.workspace_id=w.id WHERE w.id=?").get(id);
    const jid=String(row?.whatsapp_jid);
    const picked=findPicked([jid]);
    if(!row||(!picked&&(!isGroup(jid)||!evaluateChatName(this.groupSubjectCache.get(jid)||String(row.whatsapp_group_name),getSettings()).matched)))
      throw new Error("Takip edilen bir WhatsApp sohbeti seçin.");
    if (!row.anchor) {
      db.prepare("INSERT OR IGNORE INTO history_cursor(workspace_id,requested) VALUES(?,1)").run(id);
      return "İlk WhatsApp mesajı gelince geçmiş otomatik istenecek.";
    }
    const key=JSON.parse(String(row.anchor));
    if(!(await this.identities(key.remoteJid,key.remoteJidAlt)).includes(jid) || !this.sock || this.status!=="connected")throw new Error("WhatsApp bağlantısını kontrol edin.");
    if(Number(row.requested)>Date.now()-60000)return "Önceki istek için telefondan yanıt bekleniyor.";
    db.prepare("UPDATE history_cursor SET requested=? WHERE workspace_id=?").run(Date.now(),id);
    try {
      await this.sock.fetchMessageHistory(50,key,Number(row.stamp));
      return "Önceki mesajlar istendi. Telefon yanıt verirse arşive eklenecek.";
    } catch {
      db.prepare("UPDATE history_cursor SET requested=0 WHERE workspace_id=?").run(id);
      throw new Error("WhatsApp geçmiş isteğini iletemedi.");
    }
  }

  async syncGroups(): Promise<{ matched: number; ignored: number; groups: string[] }> {
    if (!this.sock || this.status !== "connected") {
      throw new Error("WhatsApp bağlı değil.");
    }
    const settings = getSettings();
    const groups = await this.sock.groupFetchAllParticipating();
    const discovered = [];

    for (const [jid, meta] of Object.entries(groups)) {
      const subject = (meta.subject || "").trim();
      if (!subject) continue;
      this.groupSubjectCache.set(jid, subject);
      if (meta.isCommunity) this.directory.community(jid);
      else this.directory.group(jid, subject, meta.participants?.length);
      discovered.push({
        jid,
        subject,
        participantCount: meta.participants?.length ?? 0,
      });
    }

    const result = syncDiscoveredGroups(discovered, settings);
    this.syncedGroupCount = result.matched;
    return result;
  }

  private refreshNames: () => Promise<void> = async () => {};

  private async loadNames() {
    this.namesLoaded ??= this.refreshNames().catch(() => {
      this.namesLoaded = null;
    });
    await Promise.race([this.namesLoaded, new Promise((r) => setTimeout(r, 15_000))]);
    // Kütüphane adları kısa bir gecikmeyle dağıtıyor; ilk açılışta kişiler eksik görünmesin.
    for (let i = 0; i < 20 && !this.directory.hasContacts(); i++) await new Promise((r) => setTimeout(r, 250));
  }

  /** Seçim ekranındaki kişi ve gruplar. Bellekte durur, kaydedilmez. */
  async listChats(): Promise<WhatsAppChat[]> {
    if (!this.sock || this.status !== "connected") throw new Error("Önce WhatsApp'ı bağlayın.");
    await this.loadNames();
    return this.directory.list();
  }

  follow(jid: string): string {
    const chat = this.directory.get(jid);
    if (!chat) throw new Error("Sohbet listede bulunamadı. Listeyi yenileyip tekrar seçin.");
    const ids = this.directory.aliases(jid);
    unignoreChat(ids);
    return findPicked(ids)?.id ?? followChat(chat);
  }

  /** Kişinin sonraki mesajları kaydedilmez; elle eklenince yeniden takip edilir. */
  ignore(jid: string) {
    ignoreChat(this.directory.aliases(jid));
  }

  /** Yazışılan kişi kendiliğinden eklenir: kimin yazacağı önceden bilinemez. */
  private async autoFollow(jid: string, ids: string[], msg: WAMessage) {
    const own = [this.sock?.user?.id, this.sock?.user?.lid].map((id) => id?.replace(/:\d+@/, "@"));
    if (!extractMessageText(msg).trim() || isIgnored(ids) || ids.some((id) => own.includes(id))) return null;
    // Yeniden başlatınca rehber boş olur; kişi telefondaki adıyla kaydedilsin.
    if (this.sock) await this.loadNames();
    const chat = this.directory.get(jid);
    if (!chat) return null;
    followChat(chat);
    return findPicked(this.directory.aliases(jid));
  }

  /** Bir kişinin bilinen bütün kimlikleri: numara ve @lid. */
  private async identities(...jids: (string | null | undefined)[]): Promise<string[]> {
    const ids = new Set<string>();
    for (const jid of jids) {
      if (!jid) continue;
      if (jid.endsWith("@lid") && this.sock && this.directory.canonical(jid).endsWith("@lid"))
        this.directory.link(jid, await this.sock.signalRepository.lidMapping.getPNForLID(jid).catch(() => null));
      for (const id of this.directory.aliases(jid)) ids.add(id);
    }
    return [...ids];
  }

  async sendText(jid: string, text: string): Promise<boolean> {
    if (!this.sock || this.status !== "connected") return false;
    if (!this.canSendNow()) {
      this.lastError = "Gönderim hız sınırı veya güvenlik molası aktif; biraz sonra tekrar deneyin.";
      return false;
    }

    try {
      const sent = await this.sock.sendMessage(jid, { text });
      this.rememberMessage(sent?.key?.id, sent?.message);
      this.markMessageHandled(sent?.key?.id);
      this.recordOutbound();
      return true;
    } catch (err) {
      const status = (err as { output?: { statusCode?: number } })?.output?.statusCode;
      if (status === 403 || status === 463) {
        this.emergencyPausedUntil = Date.now() + EMERGENCY_PAUSE_MS;
        this.lastError = "WhatsApp 403/463 uyarısı alındı; güvenlik için giden mesajlar 30 dk duraklatıldı.";
      }
      return false;
    }
  }

  private async resolveChatName(jid: string, pushName?: string | null, pnJid?: string): Promise<string> {
    if (jid.endsWith("@g.us")) {
      const cached = this.groupSubjectCache.get(jid);
      if (cached) return cached;
      if (this.sock) {
        try {
          const meta = await this.sock.groupMetadata(jid);
          if (meta?.subject) {
            this.groupSubjectCache.set(jid, meta.subject);
            return meta.subject;
          }
        } catch {
          // fallback below
        }
      }
      return jid;
    }
    return (
      pushName?.trim() ||
      this.contactNameCache.get(jid) ||
      (pnJid ? this.contactNameCache.get(pnJid) : undefined) ||
      (pnJid || jid).split("@")[0].split(":")[0]
    );
  }

  private async handleIncomingMessage(msg: WAMessage): Promise<void> {
    const jid = msg.key.remoteJid;
    // Durum paylaşımları, kanallar ve yayın listeleri dışarıda kalır.
    if (!jid || !(isGroup(jid) || isPerson(jid))) return;
    const settings = getSettings();
    if (!isGroup(jid)) this.directory.link(jid, msg.key.remoteJidAlt);
    this.directory.seen(jid, Number(msg.messageTimestamp || 0) * 1000, isGroup(jid) || msg.key.fromMe ? null : msg.pushName);
    const ids = isGroup(jid) ? [jid] : await this.identities(jid, msg.key.remoteJidAlt);
    const picked = findPicked(ids) ?? (isGroup(jid) ? null : await this.autoFollow(jid, ids, msg));
    if (picked) return this.storePicked(msg, picked);
    if (!isGroup(jid)) return;
    const chatName = await this.resolveChatName(jid);
    const evalResult = evaluateChatName(chatName, settings);
    if (!evalResult.matched || !evalResult.matchedPrefix || !evalResult.clientName) return;
    if (!this.markMessageHandled(msg.key.id)) return;
    const body = extractMessageText(msg).trim();
    if (!body) return;
    const tsSec = Number(msg.messageTimestamp || 0);
    const id = msg.key.id ? messageId(jid,msg.key.id) : newId("msg");
    if (db.prepare("SELECT 1 FROM messages WHERE id=?").get(id)) return;
    const senderJid = msg.key.participant || jid;
    const senderName = msg.key.fromMe
      ? ownName()
      : msg.pushName?.trim() ||
        this.contactNameCache.get(senderJid) ||
        senderJid.split("@")[0].split(":")[0];


    logFilteredChat({
      chatName,
      senderName,
      messagePreview: body,
      matched: evalResult.matched,
      matchedPrefix: evalResult.matchedPrefix,
      reason: evalResult.reason,
    });


    const existing = findGroupWorkspace(jid, chatName);

    let workspaceId: string;
    if (!existing) {
      if (!settings.autoCreateWorkspace) return;
      workspaceId = newId("ws");
      db.prepare(`
        INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
        VALUES (?, ?, ?, ?, ?, 'WhatsApp Grubu', ?, 'active', ?, ?)
      `).run(
        workspaceId,
        chatName,
        jid,
        evalResult.matchedPrefix,
        evalResult.clientName,
        pickColor(evalResult.clientName),
        msg.key.fromMe ? 0 : 1,
        new Date().toISOString()
      );
    } else {
      workspaceId = existing.id;
      db.prepare("UPDATE workspaces SET whatsapp_jid = ? WHERE id = ?").run(jid, workspaceId);
      if (!msg.key.fromMe) {
        db.prepare("UPDATE workspaces SET unread_count = unread_count + 1 WHERE id = ?").run(workspaceId);
      }
    }

    const direction = msg.key.fromMe ? "outbound" : "inbound";
    const sentAt = tsSec > 0 ? new Date(tsSec * 1000).toISOString() : new Date().toISOString();

    db.prepare(`
      INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(id, workspaceId, senderName, direction, body, sentAt);
    if (!msg.key.fromMe) notifyMessage(workspaceId, senderName, body, sentAt);
    this.keepMedia(msg, workspaceId, id, senderName, sentAt);
    await this.afterStored(workspaceId, msg);
  }

  /** Takip edilen sohbetin mesajı: ad kuralına bakılmaz, ön izleme günlüğüne yazılmaz. */
  private async storePicked(msg: WAMessage, chat: { id: string; name: string; jid: string }): Promise<void> {
    if (!this.markMessageHandled(msg.key.id)) return;
    const body = extractMessageText(msg).trim();
    if (!body) return;
    const mine = Boolean(msg.key.fromMe);
    const sender = mine
      ? ownName()
      : isGroup(chat.jid)
        ? msg.pushName?.trim() || (msg.key.participantAlt || msg.key.participant || "Grup üyesi").split("@")[0]!.split(":")[0]!
        : chat.name;
    const at = new Date(Number(msg.messageTimestamp || 0) * 1000 || Date.now()).toISOString();
    const id = msg.key.id ? messageId(chat.jid, msg.key.id) : newId("msg");
    const { changes } = db.prepare(`
      INSERT INTO messages (id, workspace_id, sender_name, direction, body, ai_generated, sent_at)
      VALUES (?, ?, ?, ?, ?, 0, ?) ON CONFLICT (id) DO NOTHING
    `).run(id, chat.id, sender, mine ? "outbound" : "inbound", body, at);
    if (!changes) return;
    // Telefondan cevap verdiyse öncekileri okumuştur.
    db.prepare(`UPDATE workspaces SET unread_count = ${mine ? "0" : "unread_count + 1"} WHERE id = ?`).run(chat.id);
    if (!mine) notifyMessage(chat.id, sender, body, at);
    this.keepMedia(msg, chat.id, id, sender, at);
    await this.afterStored(chat.id, msg);
  }

  /** Fotoğraf ve ses arkadan iner; mesajın görünmesi onu beklemez. */
  private keepMedia(msg: WAMessage, workspaceId: string, id: string, sender: string, at: string): void {
    const sock = this.sock;
    if (!sock) return;
    void saveMedia(msg, workspaceId, id, sender, at, (m) =>
      downloadMediaMessage(m, "buffer", {}, { logger: pino({ level: "silent" }), reuploadRequest: sock.updateMediaMessage }));
  }

  private async afterStored(workspaceId: string, msg: WAMessage): Promise<void> {
    rememberAnchor(workspaceId,msg);
    if(db.prepare("SELECT 1 FROM history_cursor WHERE workspace_id=? AND requested=1").get(workspaceId)){
      await this.requestHistory(workspaceId).catch(()=>{this.lastError="Geçmiş alınamadı. Sohbetten tekrar deneyin."});
    }
  }
}

export const whatsappBridge = new WhatsAppBridge();
