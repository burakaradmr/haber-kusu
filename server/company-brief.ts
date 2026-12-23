import type { Message } from "../shared/types.js";
import type { CompanyBrief, CompanyChat, Conflict, Source } from "../shared/company.js";
import { isBigNews, isClosing, wantsReply } from "../shared/asks.js";
import { habit } from "./habit.js";
import { classifyMessage } from "./memory.js";

/** `original`: WhatsApp'taki adı; kullanıcı uygulamada adı değiştirmiş olabilir. */
type NamedChat = CompanyChat & { original?: string };
export type ChatMessages = NamedChat & { messages: Message[]; closed: Set<string>; marked?: Set<string>; handledAt?: string | null; important?: boolean; note?: string };

const DAY = 86_400_000;
const TR_OFFSET = 3 * 3_600_000; // Türkiye yıl boyu UTC+3
const RECENT_DAYS = 14;

const WEEKDAYS = ["pazar", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi"];
const MONTHS = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
// "pazarlama" gün değildir: günün ardından yalnız ek ya da "günü" gelebilir.
const END = "(?:'?(?:y?[aeıi]|n?[ıi]|si|d[ae]|t[ae]|d[ae]ki|y?l[ae]))?(?![a-zçğıöşü])";
const DATE = new RegExp(
  `(?<![a-zçğıöşü0-9])(?:(\\d{1,2})[./](\\d{1,2})(?![0-9])|(\\d{1,2})\\s+(${MONTHS.join("|")})${END}|(bugün|yarın)${END}|(pazartesi|cumartesi|çarşamba|perşembe|pazar|salı|cuma)${END})`,
  "gu",
);
const TOPIC = /teslim|toplantı|sunum|lansman|açılış|ödeme|yayın|kurulum|eğitim|görüşme|sınav|ödev|genel kurul|etkinlik|başvuru|aidat|gezi/u;

// Bunlardan aynı anda birden fazlası olabilir (matematik ve fizik sınavı); farklı gün çelişki değildir.
const MANY = /^(sınav|ödev|etkinlik|başvuru|gezi)$/u;

const lower = (s: string) => s.toLocaleLowerCase("tr");
const dayNumber = (iso: string) => Math.floor((Date.parse(iso) + TR_OFFSET) / DAY);
const isoDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

/**
 * Mesajda geçen tek günü takvim gününe çevirir. Birden fazla farklı gün geçiyorsa null döner:
 * hangisinin geçerli olduğunu tahmin etmek yanlış uyarı üretir.
 */
export function statedDay(body: string, sentAt: string): string | null {
  // "cuma değil" ve "cumadan/pazartesiden" eski günü anlatır.
  const text = lower(body)
    .replace(/(\S+)\s+(?:günü\s+)?değil/gu, " ")
    .replace(/(?:pazartesi|cumartesi|çarşamba|perşembe|pazar|salı|cuma)'?(?:dan|den)(?![a-zçğıöşü])/gu, " ");
  const base = dayNumber(sentAt);
  const today = new Date(base * DAY);
  const days = new Set<number>();
  for (const m of text.matchAll(DATE)) {
    if (m[1] || m[3]) {
      const d = Number(m[1] ?? m[3]);
      const month = m[2] ? Number(m[2]) - 1 : MONTHS.indexOf(m[4]!);
      let at = Date.UTC(today.getUTCFullYear(), month, d);
      if (new Date(at).getUTCMonth() !== month || new Date(at).getUTCDate() !== d) continue;
      if (at / DAY < base - 60) at = Date.UTC(today.getUTCFullYear() + 1, month, d);
      days.add(at / DAY);
    } else if (m[5]) days.add(base + (m[5] === "yarın" ? 1 : 0));
    // Pazartesi günü yazılan "pazartesi" haftaya demektir; o gün için "bugün" denir.
    else days.add(base + (((WEEKDAYS.indexOf(m[6]!) - today.getUTCDay() + 6) % 7) + 1));
  }
  return days.size === 1 ? isoDay([...days][0]!) : null;
}

/** Grupta yazan kişi şirkette tanımlıysa görevi oradan alınır. */
export function toSource(chats: NamedChat[], chat: CompanyChat, m: Message): Source {
  const base = { messageId: m.id, workspaceId: chat.workspaceId, text: m.body, sentAt: m.sentAt };
  if (chat.kind === "person") return { ...base, who: chat.name, role: chat.role };
  const known = chats.find((c) => c.kind === "person" && (c.name === m.senderName || c.original === m.senderName));
  return { ...base, who: m.senderName, role: known?.role ?? "", group: chat.name };
}

/** Şirketteki bütün sohbetlerden tek özet. Metin üretmez; her satır gerçek bir mesajdır. */
export function buildBrief(chats: ChatMessages[], now = Date.now()): CompanyBrief {
  const source = (chat: ChatMessages, m: Message) => toSource(chats, chat, m);
  const recent = (m: Message) => now - Date.parse(m.sentAt) <= RECENT_DAYS * DAY;
  const waiting: CompanyBrief["waiting"] = [];
  const news: Source[] = [];
  const promises: Source[] = [];
  const stated = new Map<string, Map<string, Source & { day: string }>>();

  for (const chat of chats) {
    const live = chat.messages.filter((m) => !m.failed && !chat.closed.has(m.id));
    const lastReply = live.reduce((t, m) => (m.direction === "outbound" ? Math.max(t, Date.parse(m.sentAt)) : t), chat.handledAt ? Date.parse(chat.handledAt) : 0);
    const open = live.filter(
      (m) => m.direction === "inbound" && !m.archived && Date.parse(m.sentAt) > lastReply && !isClosing(m.body),
    );
    if (open.length) {
      const shown = open.slice(-5);
      // Son beş mesajdan eski kalan önemli mesaj, o yoksa soru da görünsün. Kullanıcının işareti tahminden önce gelir.
      const marked = open.filter((m) => chat.marked?.has(m.id));
      const big = marked.at(-1) ?? open.filter((m) => isBigNews(m.body)).at(-1);
      const old = big ?? open.filter((m) => wantsReply(m.body)).at(-1);
      if (old && !shown.includes(old)) shown[0] = old;
      // Önemli haber varsa satır onunla açılır: altındaki sohbet, haberi kimin ne zaman verdiğini gizlemesin.
      const lead = big ?? shown.at(-1)!;
      shown.splice(shown.indexOf(lead), 1);
      waiting.push({
        ...source(chat, lead),
        sentAt: open.at(-1)!.sentAt,
        since: (big ?? open[0]!).sentAt,
        others: shown.map((m) => ({ id: m.id, who: source(chat, m).who, text: m.body })),
        more: open.length - shown.length - 1,
        important: !!chat.important,
        news: !!big,
        marked: marked.map((m) => m.id),
        tip: chat.note || (chat.kind === "person" ? habit(chat.messages).text : ""),
      });
    }

    for (const m of live) {
      if (!recent(m)) continue;
      const kind = classifyMessage(m);
      if (m.direction === "outbound") {
        if (kind === "promise") promises.push(source(chat, m));
        continue;
      }
      const topic = m.body.includes("?") ? undefined : lower(m.body).match(TOPIC)?.[0];
      const day = topic ? statedDay(m.body, m.sentAt) : null;
      if (kind === "change" || kind === "decision" || day) news.push(source(chat, m));
      if (!topic || !day || MANY.test(topic)) continue;
      const s = { ...source(chat, m), day };
      const people = stated.get(topic) ?? new Map();
      const previous = people.get(s.who);
      // Aynı kişinin son sözü geçerlidir.
      if (!previous || previous.sentAt <= s.sentAt) people.set(s.who, s);
      stated.set(topic, people);
    }
  }

  const today = isoDay(Math.floor((now + TR_OFFSET) / DAY));
  const conflicts: Conflict[] = [];
  for (const [topic, people] of stated) {
    const sides = [...people.values()].filter((s) => s.day >= today).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
    if (new Set(sides.map((s) => s.day)).size > 1) conflicts.push({ topic, sides });
  }

  const newest = (a: Source, b: Source) => b.sentAt.localeCompare(a.sentAt);
  return { waiting: waiting.sort(newest), conflicts, news: news.sort(newest).slice(0, 8), promises: promises.sort(newest).slice(0, 8) };
}
