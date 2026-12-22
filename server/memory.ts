import { wantsReply } from "../shared/asks.js";
import type { MemoryItem, Message } from "../shared/types.js";

export type MemoryFlag = {
  message_id: string;
  state: "pinned" | "closed" | "failed";
};

// Always retain the original wording, sender and date rather than inventing a commitment.
export function classifyMessage(m: Message): MemoryItem["kind"] | undefined {
  const t = m.body.toLocaleLowerCase("tr");
  if (
    // "Ertelendi mi" haber değil sorudur; aşağıdaki kurallar da soruyu dışarıda bırakır.
    /(?:düzeltme|iptal edildi|ertelendi|vazgeçtik|değişti|yerine |güncellendi|öne alındı)(?!\s+m[ıiuü])/.test(
      t,
    )
  )
    return "change";
  if (
    /(?:onaylıyorum|onaylandı|kararlaştır|anlaştık|kesinleşti|karar verdik|mutabık|uygundur|teyit ediyorum)(?!\s+m[ıiuü])/.test(
      t,
    )
  )
    return "decision";
  if (
    /(?:gönderece[ğk]|iletece[ğk]|hazırlayaca[ğk]|teslim edece[ğk]|paylaşaca[ğk]|dönece[ğk]|yollayaca[ğk]|yapaca[ğk]|söz veriyorum)(?!\s+m[ıiuü])/.test(
      t,
    )
  )
    return "promise";
  if (
    m.direction === "inbound" &&
    /kısa (olsun|yaz|cevap|tut)|özet (olsun|yeter)|detaylı (olsun|yaz)|beni arama|tercih edi|geç dönme|hızlı dönüş|resmi (bir )?dil|samimi (bir )?dil/.test(
      t,
    )
  )
    return "preference";
  if (m.direction === "inbound" && wantsReply(m.body)) return "request";
  return undefined;
}

export function buildMemory(
  messages: Message[],
  flags: MemoryFlag[],
): MemoryItem[] {
  const states = new Map(flags.map((f) => [f.message_id, f.state]));
  const result: MemoryItem[] = [];
  for (const m of messages) {
    const state = states.get(m.id);
    if (state === "failed") continue;
    const kind = classifyMessage(m);
    if (!kind && !state) continue;
    result.push({
      messageId: m.id,
      kind: kind ?? "note",
      state: state ?? "suggested",
    });
  }
  return result.reverse();
}

export function draftEvidence(memory: MemoryItem[], messages: Message[]) {
  const byId = new Map(messages.map((m) => [m.id, m]));
  return memory
    .filter((f) => f.state !== "closed")
    .sort((a, b) => Number(b.state === "pinned") - Number(a.state === "pinned"))
    .slice(0, 12)
    .flatMap((f) => {
      const m = byId.get(f.messageId);
      return m
        ? [
            {
              kind: f.kind,
              date: m.sentAt,
              author: m.direction === "outbound" ? "Biz" : m.senderName,
              text: m.body.slice(0, 320),
            },
          ]
        : [];
    });
}

const topicPattern =
  /toplantı|sınav|teslim|sunum|randevu|ödeme|teklif|görüşme|fatura|eğitim|gezi/u;
export function confirmation(
  messages: Message[],
  memory: MemoryItem[],
  casual: boolean,
) {
  const last = messages.at(-1);
  if (!last || last.direction !== "inbound") return;
  const question = last.body.toLocaleLowerCase("tr");
  if (!/teyit|ne zaman|kaçta|hangi gün|hangi saat|nerede/u.test(question))
    return;
  const topic = question.match(topicPattern)?.[0];
  if (!topic) return;
  const facts = new Set(
    memory
      .filter(
        (m) => m.state !== "closed" && ["change", "decision"].includes(m.kind),
      )
      .map((m) => m.messageId),
  );
  const source = messages
    .slice(0, -1)
    .reverse()
    .find(
      (m) => facts.has(m.id) && m.body.toLocaleLowerCase("tr").includes(topic),
    );
  if (!source || source.body.length > 280 || source.body.includes("?")) return;
  const quote = source.body.replace(/^düzeltme\s*[:,-]\s*/iu, "").trim();
  return (
    (casual
      ? "Selam, son bilgi şöyle"
      : "Merhaba, son paylaşılan bilgi şöyle") +
    "\n" +
    quote
  );
}
