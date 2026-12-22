import type { AppSettings } from "../shared/types.js";
import { findGroupWorkspace, db, logFilteredChat, newId } from "./db.js";
import { evaluateChatName } from "./filter.js";

const AVATAR_PALETTE = [
  "#2F6846",
  "#2C4A6E",
  "#9A5B25",
  "#7C3E58",
  "#4A5D23",
  "#6B4E3D",
  "#2E5E63",
];

export function pickColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

export interface DiscoveredGroup {
  jid: string;
  subject: string;
  participantCount?: number;
}

export interface GroupSyncResult {
  matched: number;
  ignored: number;
  groups: string[];
}

/**
 * Applies the prefix filter to a list of WhatsApp groups and creates/links
 * workspaces for the matched ones. Shared by the Baileys and Evolution bridges.
 */
export function syncDiscoveredGroups(
  groups: DiscoveredGroup[],
  settings: AppSettings
): GroupSyncResult {
  let matched = 0;
  let ignored = 0;
  const matchedNames: string[] = [];

  for (const group of groups) {
    const subject = (group.subject || "").trim();
    if (!subject) continue;

    const res = evaluateChatName(subject, settings);
    if (res.matched && res.matchedPrefix && res.clientName) {
      matched++;
      matchedNames.push(subject);
      const existing = findGroupWorkspace(group.jid, subject);

      if (existing) {
        db.prepare("UPDATE workspaces SET whatsapp_jid = ?, whatsapp_group_name = ? WHERE id = ?").run(
          group.jid,
          subject,
          existing.id
        );
      } else if (settings.autoCreateWorkspace) {
        const id = newId("ws");
        db.prepare(`
          INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, company_or_role, avatar_color, status, unread_count, created_at)
          VALUES (?, ?, ?, ?, ?, 'WhatsApp Grubu', ?, 'active', 0, ?)
        `).run(
          id,
          subject,
          group.jid,
          res.matchedPrefix,
          res.clientName,
          pickColor(res.clientName),
          new Date().toISOString()
        );
      }
    } else {
      ignored++;
      logFilteredChat({
        chatName: subject,
        senderName: "Grup Taraması",
        messagePreview: `${group.participantCount ?? 0} katılımcılı grup`,
        matched: false,
        matchedPrefix: null,
        reason: res.reason,
      });
    }
  }

  return { matched, ignored, groups: matchedNames };
}