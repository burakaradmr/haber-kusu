/**
 * Mesaj soru ya da istek mi? Sohbette işaretlemek içindir; bekleyenler listesi buna bağlı değildir.
 * WhatsApp'ta soru işareti ve Türkçe harf çoğu zaman yazılmaz:
 * "geliyon mu", "nerdesin", "musait misin", "beni ara".
 */
const plain = (s: string) =>
  s.toLocaleLowerCase("tr")
    .replace(/[ışçğüöâîû]/g, (c) => ({ ı: "i", ş: "s", ç: "c", ğ: "g", ü: "u", ö: "o", â: "a", î: "i", û: "u" })[c]!)
    .replace(/(\p{L})\1{2,}/gu, "$1") // "nerdesinnn"
    .replace(/[^a-z0-9?']+/g, " ")
    .trim();

const QUESTION = new RegExp(
  [
    "\\?",
    // "geliyon mu", "müsait misin", "var mıydı"; bitişik yazılan "gelirmisin", "varmı"
    "[a-z0-9] m[iu]+(?:s[iu]?n(?:[iu]z)?|y[iu]m|y[iu]z|yd[iu][a-z]*|ym[iu]s[a-z]*|d[iu]r)?\\b",
    "[a-z]m[iu]s[iu]n(?:[iu]z)?\\b",
    "\\b(?:var|yok|olur|oldu|tamam|iyi|degil|geldi|bitti|lazim|gerek)m[iu]\\b",
    // Bitişik yazılan fiil: "geliyonmu", "yedinmi", "gelcekmi". "Yardımı", "alarmı", "yirmi" değil.
    "[a-z](?:yon|yor|yo|cen|can|cek|cak|din|dun|tin|tun|lir|rir|nir|mez|maz)m[iu]\\b|\\bdimi\\b",
    "\\bacaba\\b",
    "\\bnere[a-z]*|\\bnerd[a-z]*|\\bnas[iı]l(?!sa\\b| olsa\\b| guzel)[a-z]*|\\bniye\\b|\\bneden\\b|\\bnicin\\b|\\bhangi[a-z]*",
    "\\bkac(?:ta|a|i|ar|inci|iniz|imiz|tane|tan)?\\b",
    "\\bkim(?! bilir)(?:in|e|i|de|den|le|ler|lerle|sin|siniz)?\\b",
    "\\bnap(?:i|c|t|a)[a-z]*|\\bn'?aber\\b|\\bne haber\\b|\\bnbr\\b",
    "\\bne (?:zaman|yap|yapi|yapt|oldu|oluyo|olacak|olcak|diyo|dedi|dersin|dersiniz|dusunuyo|var\\b|lazim|alayim|getireyim|istiyo|istersin|is\\b|durumda)[a-z]*",
    "\\bne(?:y|ydi|ymis|yin|yi|yle|den)\\b|\\bne [a-z]+[ae]y[iu]m\\b",
    "\\bne kadar(?! (?:guzel|iyi|tatli|cok|hos|kotu|buyuk))",
  ].join("|"),
);

const DO = "ara|gel|yaz|at|gonder|yolla|getir|soyle|bak|ac|al|ver|anlat|hatirlat|cagir|gotur|don";
const REQUEST = new RegExp(
  [
    `\\b(?:${DO})(?:sana|sene|sin|siniz)\\b`,
    // "Yazın görüşürüz", "gelin güzeldi": bu ek yalnız cümle sonunda emirdir.
    `\\b(?:${DO})(?:in|iniz)$`,
    "\\bgonderin\\b",
    `\\b(?:bana|beni|bize|bizi)\\b.*\\b(?:${DO})\\b`,
    `\\b(?:${DO}) (?:beni|bana|bizi|bize)\\b`,
    "\\bhaber (?:ver|et)[a-z]*\\b(?<!(?:verdi|etti|veririm|ederim)[a-z]*)",
    // Cümle emirle biter: "gelirken ekmek al", "telefonu aç". "Bu ara", "az ver" değil.
    `(?<!\\b(?:bu|o|su|az|iki|bos|ilk|son))(?:^| )(?:${DO})$`,
    "\\bal gelirken\\b|\\bgelirken .*\\bal\\b",
    "\\brica (?:ederim|ediyorum)|\\bbekliyorum\\b|\\bgerekli\\b|\\byapilacak\\b|\\bteslim tarihi\\b|\\bistiyorum\\b|\\bpaylasin\\b|\\bgetirilecek\\b|\\blutfen\\b",
  ].join("|"),
);
const CALL = /(?: (?:kanka|kank|knk|abi|abla|hocam|hoca|oglum|kizim|canim|askim|bro|ya|artik|hemen|bi|anne|baba|bey|hanim))+$/;

const CLOSING = /\b(?:tamam(?:dir)?|tmm|ok|okey|peki|olur|anladim|sag ?ol(?:un|asin)?|saol|cok tesekkur(?:ler)?|tesekkur(?:ler)?(?: ederim| ederiz)?|tsk(?:ler)?|eyvallah|eyw|rica ederim|gorusuruz|iyi (?:geceler|gunler|aksamlar)|allah razi olsun|bb|cikartma|(?:ha){2,}h?|(?:ah){2,}a?)\b/g;
const EXTRA = /\b(?:kanka|kank|knk|abi|abla|hocam|hoca|oglum|kizim|canim|askim|bro|anne|baba|bey|hanim|cok|o zaman)\b/g;
const SMILE = /[👍👌🙏👏💪🤝❤🧡💛💚💙💜🤍♥😂🤣😊🙂😀😃😄😁😅😆😉😍🥰😘😎☺🤗✅\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu;

/**
 * Yalnız konuşmayı bitiren mesaj mı: "tamam kanka", "sağ ol", 👍. Listeden ancak bunlar elenir;
 * tanınmayan her şey ("Ahmet abiyi kaybettik", 😭, başka dildeki yazı) görünür kalır.
 */
export function isClosing(body: string) {
  const rest = body.replace(SMILE, "");
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}?]/u.test(rest)) return true;
  if (/[?\p{Extended_Pictographic}]/u.test(rest) || /[^\P{L}\p{Script=Latin}]/u.test(rest)) return false;
  const left = plain(rest).replace(CLOSING, "");
  return left !== plain(rest) && !left.replace(EXTRA, "").trim();
}

const NEWS = new RegExp(
  [
    "\\bkaybettik\\b|\\bvefat|\\bcenaze|\\btaziye|\\bbas(?:in|iniz|imiz) sag ?ol",
    "\\bhastane|\\bambulans|\\bameliyat|\\byogun bakim|\\bkaza(?:da|dan)?\\b|\\bkalp krizi|\\bbayildi|\\byaralan|\\bdogurdu\\b|\\bdogum yapti",
    "\\bimdat|\\byardim (?:et|lazim)|\\byangin|\\bdeprem|\\bkarakol|\\bgozalti|\\bcalindi|\\bsu basti|\\bkovuldu|\\bisten cikar",
    "\\bacil(?:en)?\\b(?! degil)|\\bhemen ara\\b|\\bson (?:gun|saat)\\b|\\biptal\\b|\\bertelendi",
  ].join("|"),
);
/** Kimden gelirse gelsin öne alınacak haber mi? Yalnız sırayı değiştirir, hiçbir mesajı elemez. */
export const isBigNews = (body: string) => NEWS.test(plain(body)) || /öldü|ölmüş/.test(body.toLocaleLowerCase("tr"));

export function wantsReply(body: string) {
  const t = plain(body);
  return QUESTION.test(t) || REQUEST.test(t.replace(CALL, ""));
}
