// Denemede gerçek WhatsApp yoktur; "gönderilen" mesaj yalnız bu sayfada kalır.
import type { WhatsAppBridgeStatus, WhatsAppChat } from "../../shared/types";
import { followChat, ignoreChat, isIgnored, unignoreChat } from "../../server/chats";
import { db } from "../../server/db";

const OTHERS: [id: string, name: string, group?: boolean][] = [["d1", "Halı Saha", true], ["d2", "Yurt Kat 3", true], ["d3", "Emre"], ["d4", "Teyzem"]];
let status: WhatsAppBridgeStatus["status"] = "connected";
const chats = (): WhatsAppChat[] => [
  ...db.prepare("SELECT whatsapp_jid AS jid, client_name AS name FROM workspaces WHERE whatsapp_jid IS NOT NULL").all().map((w) => ({ jid: String(w.jid), name: String(w.name) })),
  ...OTHERS.map(([id, name, group]) => ({ jid: `${id}@${group ? "g.us" : "s.whatsapp.net"}`, name })),
].filter((c, i, all) => all.findIndex((x) => x.jid === c.jid) === i)
  .map((c) => ({ ...c, kind: c.jid.endsWith("@g.us") ? "group" : "person", lastAt: null, members: undefined }));

export const normalizePairingPhone = (phone?: string | null) => phone ?? null;
export const whatsappBridge = {
  getStatus: () => ({ status, hasSavedSession: true, phoneNumber: null, pushName: null, qrDataUrl: null, pairingCode: null, lastError: null }) as unknown as WhatsAppBridgeStatus,
  async connect() { status = "connected"; return this.getStatus(); },
  async disconnect() { status = "disconnected"; return this.getStatus(); },
  async logout() { status = "disconnected"; return this.getStatus(); },
  async listChats() { return chats(); },
  follow(jid: string) {
    const chat = chats().find((c) => c.jid === jid);
    if (!chat) throw new Error("Sohbet bulunamadı.");
    unignoreChat([jid]);
    return followChat(chat);
  },
  ignore: (jid: string) => ignoreChat([jid]),
  isIgnored,
  async syncGroups() { return { matched: 0, ignored: 0, groups: [] }; },
  async requestHistory() { throw new Error("Deneme sürümünde eski mesaj istenemez."); },
  async sendText() { return status === "connected"; },
  autoConnectIfSaved() {},
};
