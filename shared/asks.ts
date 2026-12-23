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

// "Maçı kaybettik", "3-1 kaybettik", "çok zaman kaybettik" haber değildir. Yalnız kaybedilen şey hemen yanında
// yazıyorsa elenir; "maçtan dönerken Ahmet abiyi kaybettik" ve tek başına "kaybettik" önemli kalır.
const GAME = "(?:mac|final|derbi|oyun|set|raund|kupa|sampiyonlug|lig|puan|penalti|secim|iddia|bahis|bahs|kupon)";
const THING = `(?:${GAME}|para|dava|ihale|anahtar|telefon|cuzdan|canta|kumanda|yol|(?<!\\b(?:o|ne|bu) )zaman|vakit|vakt|baglanti)`;
const OBJECT = "(?:[iu]|y[iu]|s[iu]|s[iu]n[iu]|[iu]m[iu]z[iu]|m[iu]z[iu]|l[ae]r[iu]|l[ae]r[iu]m[iu]z[iu])?";
const BETWEEN = "(?:(?:da|de|yine|gene|cok|fena|kotu|maalesef|malesef|ya|be|kanka|bitti|son|dakikada|dakika|farkla|evde|dun|bugun|\\d+) )*";
const LOST = [
  `(?<!(?:\\b${THING}${OBJECT}|\\b${GAME}(?:l[ae]r)?[dt][ae]|\\buzatmalarda|\\bdeplasmanda|\\b\\d \\d|\\b(?:yine|gene)) ${BETWEEN})\\bkaybettik\\b(?! ${BETWEEN}(?:${THING}${OBJECT}\\b|\\d \\d\\b))`,
  // "annemi kaybettim", "babasını kaybetti"
  "\\b(?:anne|baba|dede|nine|anneanne|babaanne|abi|abla|kardes|amca|dayi|teyze|hala|yenge|eniste|kuzen|es|ogl|kiz|bebeg)(?:[iu]?m|[iu]?n|s[iu]n|[iu]?m[iu]z|l[ae]r[iu]n|y)?[iu] kaybet(?:t[iu]|m[iu]s)[a-z]*",
].join("|");

const NEWS = new RegExp(
  [
    LOST,
    "\\bvefat|\\bcenaze|\\btaziye|\\bbas(?:in|iniz|imiz) sag ?ol",
    "\\bhastane|\\bambulans|\\bameliyat|\\byogun bakim|\\bkaza(?:da|dan)?\\b|\\bkalp krizi|\\bbayildi|\\byaralan|\\bdogurdu\\b|\\bdogum yapti",
    "\\bimdat|\\byardim (?:et|lazim)|\\byangin|\\bdeprem|\\bkarakol|\\bgozalti|\\bcalindi|\\bsu basti|\\bkovuldu|\\bisten cikar(?:d[iu]l|[iu]l|[iu]yor|t|m[iu]s)",
    "\\bacil(?:en)?\\b(?! degil)|\\bhemen ara\\b|\\bson (?:gun|saat)\\b|\\biptal\\b(?! (?:degil|olmadi|olmamis|edilmedi|etme))|\\bertelendi",
  ].join("|"),
);
// "Gülmekten öldüm", "şarjım öldü", "işimi böldü" haber değildir. "ö" ile "o" ayrılsın diye harfler sadeleştirilmeden bakılır.
const DIED = /(?<!\p{L})(?<!(?:gülmekten|yorgunluktan|meraktan|sıkıntıdan|şarj\p{L}*|pil\p{L}*|telefon\p{L}*|bilgisayar\p{L}*|oyunda) )(?:öldü(?![mkr])|ölmüş(?!üm|üz)|öldürüldü|öldürmüş)/u;
/** Kimden gelirse gelsin öne alınacak haber mi? Yalnız sırayı değiştirir, hiçbir mesajı elemez. */
export const isBigNews = (body: string) => NEWS.test(plain(body)) || DIED.test(body.toLocaleLowerCase("tr"));

// İş ve okul: geç görülürse başa iş açacak dört şey. Tek kelimeye bakılmaz; neyin ne olduğu yan yana aranır.
// Güzel haber, dosya gönderme ve selamlaşma bilerek yoktur.
const some = (n: number) => `(?: [a-z0-9]+){0,${n}} `;
/** "toplantıda", "dersten" değil: orada olan başka bir şey anlatılıyordur. */
const about = (words: string) => `\\b(?:${words})(?![a-z]*[dt][ae]n?\\b)[a-z]*`;
const PLAN = about("toplanti|sunum|sinav|vize|mulakat|gorusme|randevu|ders|vardiya|mesai|nobet|teslim|egitim|etkinlik|seminer|acilis|durusma|staj|lansman");
const PAPER = about("odev|proje|rapor|sunum|belge|evrak|form|basvuru|sozlesme|teklif|tez");
const DAYS = "pazartesi|sali|carsamba|persembe|cuma|cumartesi|pazar";
const TO = `(?:\\d{1,2}(?: \\d\\d)? y?[ae]|one|ileri(?:ye)?|geri(?:ye)?|haftaya|yarina|bugune|sabaha|aksama|sonraya|(?:${DAYS})y?[ae]?|(?:${DAYS}) gunune)`;
const WORK = new RegExp(
  [
    // Saat veya gün değişti
    `${PLAN}${some(4)}?${TO} (?:al[iu]nd[iu]|al[iu]nm[iu]s|ald[iu]k|ald[iu]lar|cekildi|cekilmis|cektiler|kayd[iu]|kaym[iu]s|kayd[iu]r[iu]ld[iu]|kald[iu]|kalm[iu]s|tas[iu]nd[iu])\\b`,
    `${PLAN}(?:${some(3)}| )(?:degisti(?:rildi|rdiler)?|degismis)\\b`,
    // Bugün yetişmesi lazım
    `(?=.*\\b(?:bugun|yarin|yarina|aksama|sabaha|oglene|kadar|(?:${DAYS})y[ae])\\b).*\\b(?:yetismesi|yetistirme(?!m )[a-z]*|yetistirilme[a-z]*|imzalama(?!m )[a-z]*|imzalanma[a-z]*|teslim etme(?!m )[a-z]*|teslim edilme[a-z]*|onaylama(?!m )[a-z]*|onaylanma[a-z]*) (?:lazim|gerek[a-z]*|sart)\\b`,
    `${PAPER}(?![^?]*\\?)(?:${some(3)}| )(?:bugun|yarin|aksam|sabah|\\d{1,2})(?:${some(3)}| )kadar\\b(?!.*\\bm[iu]s[iu]n)`,
    "\\bson teslim(?:i|imiz)?\\b|\\bteslim (?:tarihi|gunu|saati) (?:bugun|yarin|gecti|geciyor)\\b",
    // Bir şey bozuldu
    `${about("site|sistem|sunucu|server|uygulama|yazici|kasa|panel|(?<!(?:camasir|bulasik|kahve) )makine")}(?:${some(2)}| )(?:coktu|cokmus|calismiyor|acilmiyor|bozuldu|bozulmus|patladi|hata veriyor)\\b`,
    `\\b(?:kimse|musteri|musteriler)(?:${some(2)}| )(?:giremiyor|ulasamiyor)`,
    `${about("siparis|kargo|teslimat|sevkiyat|koli|fatura|evrak|rapor|teklif|sozlesme|basvuru")}(?:${some(3)}| )(?:yanlis|eksik|hasarli|kayip|hatali|kaybol(?:du|mus)|gecik(?:ti|mis|ecek|iyor)|reddedil(?:di|mis)|silin(?:di|mis))\\b(?! (?:yok|degil|olmasin))`,
    // Para veya iş tehlikede
    `${about("odeme|maas|avans|fatura|havale|para|hakedis")}(?:${some(3)}| )(?:gelmedi|gelmemis|yatmadi|yatmamis|yap[iu]lmad[iu]|yap[iu]lmam[iu]s|odenmedi|odenmemis|alamad[iu]k)\\b`,
    `\\b(?:musteri|patron|mudur|yonetim|tedarikci|firma)[a-z]*(?:${some(3)}| )(?:vazgec(?!me)[a-z]*|kizgin|sinirli|sikayet(?:ci| et(?!me)[a-z]*)|memnun degil|ayrildi)`,
    `\\b(?:patron|mudur|hoca|musteri)[a-z]*(?:${some(2)}| )seni (?:soruyor|ariyor|bekliyor|cagiriyor)`,
    "\\bistifa et(?:ti|mis|iyor)|\\b(?:toplantiya|derse|sinava|mesaiye|ise) gec kald[iu]n",
    `${about("sozlesme|anlasma|proje")}(?:${some(2)}| )(?:feshedil|askiya alin|durduruldu)`,
  ].join("|"),
);
/** İşte veya okulda geç görülmemesi gereken mesaj mı? Yalnız sırayı değiştirir. */
export const isWorkNews = (body: string) => WORK.test(plain(body.slice(0, 2000)).replaceAll("'", " "));

export function wantsReply(body: string) {
  const t = plain(body);
  return QUESTION.test(t) || REQUEST.test(t.replace(CALL, ""));
}
