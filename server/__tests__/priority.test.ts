import { test } from "node:test";
import assert from "node:assert/strict";
import { isBigNews, isWorkNews } from "../../shared/asks.js";
import { inFolder } from "../../shared/names.js";
import { habit } from "../habit.js";
import type { Message } from "../../shared/types.js";

// Hepsi uydurma.
test("Important news is recognised by meaning, ordinary chat is not", () => {
  const big = ["Ahmet abiyi kaybettik", "dedem vefat etti", "başın sağolsun", "cenaze yarın", "babam hastanede", "kaza yaptık", "annem ameliyata girdi", "acil ara beni", "acilen dön", "yarınki sınav iptal", "toplantı ertelendi", "başvuru için son gün", "telefonum çalındı", "köpeğimiz öldü"];
  const small = ["selam", "tamam oldu", "ne oldu", "yemek hazır", "para kazandım", "acil değil", "başka bir şey", "geldim", "sınav nasıldı", "son durumu yazarım", "kazak aldım", "acıktım"];
  assert.deepEqual(big.filter((s) => !isBigNews(s)), []);
  assert.deepEqual(small.filter((s) => isBigNews(s)), []);
});

test("Losing a match is not losing a person", () => {
  const big = ["dün gece kaybettik", "maçtan dönerken Ahmet abiyi kaybettik", "Rıza amcayı kaybettik, maça gelemem", "maçı kaybettik ama asıl Rıza abiyi kaybettik", "Umut'u kaybettik", "dedemi yolda kaybettik", "babamı o zaman kaybettik", "annemi kaybettim", "Ali babasını kaybetti", "eşini kaybetmiş", "dedemin öldüğünü yeni öğrendim", "komşu ölmüş", "amcası hastalıktan öldü"];
  const small = ["maçı kaybettik", "Maçı yine kaybettik ya", "kaybettik ya maçı", "3-1 kaybettik", "kaybettik 2-0", "penaltılarda kaybettik", "finali son dakikada kaybettik", "yine kaybettik", "anahtarı kaybettik", "çok zaman kaybettik", "eşyamı kaybettim", "gülmekten öldüm", "yorgunluktan öldük", "şarjım öldü", "işimi böldü", "pastayı bölmüş"];
  assert.deepEqual(big.filter((s) => !isBigNews(s)), []);
  assert.deepEqual(small.filter((s) => isBigNews(s)), []);
});

test("Work and school messages that hurt when seen late are recognised, ordinary ones are not", () => {
  const work = ["toplantı yarın 10'a alındı", "Toplantı 14:30'a alındı", "sunum cumaya kaldı", "vardiyan değişti", "teslim tarihi öne çekildi", "sözleşmeyi bugün imzalamamız lazım", "bugün 17:00'ye kadar yetişmesi lazım", "ödevi yarın akşama kadar sisteme yükleyin", "raporu bugün 5'e kadar atın", "projenin son teslimi pazar", "site çöktü", "sistem çalışmıyor kimse giremiyor", "sipariş yanlış gitmiş", "ödeme hâlâ gelmedi", "müşteri vazgeçti", "müşteri çok kızgın hemen dönmen lazım", "patron seni soruyor"];
  const plain = ["maç 9'a alındı", "maç cumaya kaldı", "oyun çöktü", "fikrim değişti", "derste hoca saçını değişmiş", "toplantıda not alındı", "toplantı notlarını attım", "sınava 3 gün kaldı", "günaydın ekip", "teklif dosyası ektedir", "ödeme geldi", "maaş yattı", "kargoda eksik yok", "müşteri vazgeçmedi", "bugün diziyi bitirmem lazım", "maça yetişmem lazım", "akşama kadar uyudum", "çamaşır makinesi bozuldu", "annem seni soruyor", "işten çıkarken ekmek al", "iptal değil geliyoruz"];
  assert.deepEqual(work.filter((s) => !isWorkNews(s)), []);
  assert.deepEqual(plain.filter((s) => isWorkNews(s) || isBigNews(s)), []);
  const t = performance.now();
  for (const s of ["toplantı ", "rapor yarın ", "kasa 1 "]) isWorkNews(s.repeat(5000));
  assert.ok(performance.now() - t < 500, "çok uzun mesaj uygulamayı bekletmez");
});

test("A person in a folder carries the folder name once", () => {
  assert.equal(inFolder("Deniz Yılmaz", "Abc"), "Abc - Deniz Yılmaz");
  assert.equal(inFolder("ABC - Proje", "Abc"), "ABC - Proje");
  assert.equal(inFolder("Abcan", "Abc"), "Abc - Abcan");
  assert.equal(inFolder("Abc", "Abc"), "Abc");
  assert.equal(inFolder("Ali"), "Ali");
});

test("Habits come from many messages, never from a few", () => {
  const talk = (...bodies: string[]) => bodies.map((body, i): Message => ({ id: String(i), workspaceId: "x", senderName: "A", direction: "inbound", body, aiGenerated: false, sentAt: "2026-12-22T10:00:00Z" }));
  const six = (...b: string[]) => talk(...Array.from({ length: 6 }, () => b).flat());
  assert.deepEqual(habit(talk("selam kanka", "naber kanka", "aynen knk")).traits, [], "üç mesajdan hüküm çıkmaz");
  const casual = habit(six("naber kanka", "aynen knk"));
  assert.equal(casual.text, "Samimi yazıyor, kısa mesajlar yazıyor");
  assert.deepEqual([casual.formal, casual.looked, casual.traits[0]!.hits, casual.traits[0]!.examples.length], [false, 12, 12, 2]);
  assert.equal(habit(six("Sayın Hocam, dosyayı inceleyip bana dönebilir misiniz", "Bilgilerinize sunar iyi çalışmalar dilerim efendim")).text, "Resmi yazıyor");
  assert.equal(habit(six("yarın okula geç gideceğim sanırım", "akşam eve erken döneceğim galiba")).text, "");
});

test("A stated wish needs one message, and the latest wish wins", () => {
  const talk = (...bodies: string[]) => bodies.map((body, i): Message => ({ id: String(i), workspaceId: "x", senderName: "A", direction: "inbound", body, aiGenerated: false, sentAt: "2026-12-22T10:00:00Z" }));
  const [t] = habit(talk("Özet yeter bana", "Tamam")).traits;
  assert.deepEqual([t!.text, t!.asked, t!.examples], ["Kısa cevap istiyor", true, [{ id: "0", text: "Özet yeter bana" }]]);
  assert.equal(habit(talk("kısa yaz", "bu sefer detaylı anlat")).text, "Ayrıntılı cevap istiyor");
  assert.equal(habit(talk("lütfen geç dönmeyin")).text, "Bekletilmeyi sevmiyor");
  for (const s of ["kısa bir işim var", "geç döneceğim", "seni bekletmedim", "özet çıkardım", "internet yetmedi"]) assert.equal(habit(talk(s)).text, "", s);
});
