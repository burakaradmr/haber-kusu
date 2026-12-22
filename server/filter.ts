import type { AppSettings } from "../shared/types.js";

export interface FilterResult {
  matched: boolean;
  matchedPrefix: string | null;
  clientName: string | null;
  reason: string;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function evaluateChatName(
  rawChatName: string,
  settings: Pick<AppSettings, "prefixes" | "separator" | "caseSensitive">,
  allowExactGroup = true
): FilterResult {
  const chatName = rawChatName.trim();
  if (!chatName) {
    return {
      matched: false,
      matchedPrefix: null,
      clientName: null,
      reason: "Sohbet adı boş.",
    };
  }

  const activePrefixes = settings.prefixes
    .map((p) => p.trim())
    .filter(Boolean);

  if (activePrefixes.length === 0) {
    return {
      matched: false,
      matchedPrefix: null,
      clientName: null,
      reason: "Hiç ön ek tanımlı değil.",
    };
  }

  const sep = settings.separator.trim() || "-";
  const sepPattern =
    sep === "-" ? "[-–—]" : escapeRegex(sep);
  const flags = settings.caseSensitive ? "" : "i";

  for (const prefix of activePrefixes) {
    if (prefix.startsWith("=")) {
      const group = prefix.slice(1).trim();
      if (allowExactGroup && (settings.caseSensitive ? group === chatName : group.toLocaleLowerCase("tr") === chatName.toLocaleLowerCase("tr"))) {
        return { matched:true, matchedPrefix:prefix, clientName:chatName, reason:"Grup adı tam eşleşti." };
      }
      continue;
    }
    const regex = new RegExp(
      `^${escapeRegex(prefix)}\\s*${sepPattern}\\s*(.+)$`,
      flags
    );
    const match = chatName.match(regex);
    if (match && match[1]?.trim()) {
      return {
        matched: true,
        matchedPrefix: prefix,
        clientName: match[1].trim(),
        reason: `'${prefix}' ön ek ile eşleşti.`,
      };
    }
  }

  return {
    matched: false,
    matchedPrefix: null,
    clientName: null,
    reason: `Tanımlı ön eklerle (${activePrefixes.join(", ")}) eşleşmiyor; kişisel/ilgisiz sohbet olarak filtrelendi.`,
  };
}
