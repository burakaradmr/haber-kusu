import type { Message, Trait } from "../shared/types.js";

/** Bundan az mesajdan alışkanlık çıkarılmaz. */
export const MIN_MESSAGES = 10;
const MIN_HITS = 3;

const FORMAL = /(?<!\p{L})(?:sayın|saygılar\p{L}*|bey|hanım|iyi çalışmalar|bilgilerinize|arz ederim|rica ederim|teşekkür ederim|\p{L}{3,}(?:[ıiuü]r|a?bil[ıi]r|ar|er) m[ıi]s[ıi]n[ıi]z)(?!\p{L})/u;
const CASUAL = /(?<!\p{L})(?:kanka|knk|kank|bro|moruk|lan|olm|oğlum|eyw|eyvallah|naber|nbr|aynen|haha\p{L}*|sjsj\p{L}*)(?!\p{L})|[😂🤣😅]/u;
const IMPATIENT = /geç (?:dön|cevap|yaz)|beklet|cevap ver|cevap yaz|neden yazm[ıi]yor|orda m[ıi]s[ıi]n|orada m[ıi]s[ıi]n|\?\?/u;
// Kişi bunu açıkça istemiştir; tek mesaj yeter.
const WANTS_SHORT = /(?<!\p{L})(?:kısa|özet|net)(?: ve net| ve kısa)? (?:cevap|yaz|tut|olsun|yeter|geç)|(?<!\p{L})uzatma(?!\p{L})/u;
const WANTS_LONG = /(?<!\p{L})(?:detaylı|ayrıntılı) (?:cevap|yaz|anlat|olsun|açıkla)/u;
const NO_DELAY = /(?<!\p{L})(?:geç (?:dönme|yazma|cevap verme)|bekletme)(?:yin|yiniz|n|sen)?(?!\p{L})/u;

/** Mesajlarından görülen alışkanlıklar; her biri dayandığı mesajlarla gelir. */
export function habit(messages: Message[]): { formal?: boolean; text: string; traits: Trait[]; looked: number } {
  const inbound = messages.filter((m) => m.direction === "inbound" && !/^\[/.test(m.body)).slice(-60);
  const find = (re: RegExp) => inbound.filter((m) => re.test(m.body.toLocaleLowerCase("tr")));
  const traits: Trait[] = [];
  const add = (text: string, hits: Message[], asked = false) =>
    traits.push({ text, asked, hits: hits.length, examples: hits.slice(-2).reverse().map((m) => ({ id: m.id, text: m.body })) });

  const [short, long] = [find(WANTS_SHORT), find(WANTS_LONG)];
  const later = (a: Message[], b: Message[]) => a.length > 0 && inbound.indexOf(a.at(-1)!) >= (b.length ? inbound.indexOf(b.at(-1)!) : -1);
  if (later(short, long)) add("Kısa cevap istiyor", short, true);
  else if (long.length) add("Ayrıntılı cevap istiyor", long, true);
  const [told, pushed] = [find(NO_DELAY), find(IMPATIENT)];
  if (told.length) add("Bekletilmeyi sevmiyor", told, true);

  let formal: boolean | undefined;
  if (inbound.length >= MIN_MESSAGES) {
    const [f, c] = [find(FORMAL), find(CASUAL)];
    if (f.length >= MIN_HITS && f.length > c.length * 2) { formal = true; add("Resmi yazıyor", f); }
    if (c.length >= MIN_HITS && c.length > f.length * 2) { formal = false; add("Samimi yazıyor", c); }
    const brief = inbound.filter((m) => m.body.trim().split(/\s+/).length <= 4);
    if (brief.length > inbound.length * 0.6) add("Kısa mesajlar yazıyor", brief);
    if (!told.length && pushed.length >= MIN_HITS) add("Beklemekten hoşlanmıyor gibi", pushed);
  }
  const text = traits.map((t, i) => (i ? t.text[0]!.toLocaleLowerCase("tr") + t.text.slice(1) : t.text)).join(", ");
  return { formal, text, traits, looked: inbound.length };
}
