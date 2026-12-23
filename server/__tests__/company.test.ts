import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Message } from "../../shared/types.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ww-company-"));
process.env.NODE_ENV = "test";
process.env.WW_AI_DISABLED = "1";
process.env.WW_HIDE_DEMO = "1";
process.env.WW_DB_PATH = path.join(dir, "test.db");
const { app } = await import("../index.js");
const { db } = await import("../db.js");
const { buildBrief, statedDay } = await import("../company-brief.js");
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
after(() => {
  server.close();
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const TUE = "2026-12-22T09:00:00Z"; // salı
const NOW = Date.parse("2026-12-22T12:00:00Z");
let n = 0;
const msg = (body: string, sentAt = TUE, direction: Message["direction"] = "inbound", senderName = "X"): Message => ({
  id: `m${++n}`, workspaceId: "w", senderName, direction, body, aiGenerated: false, sentAt,
});
const chat = (name: string, messages: Message[], kind: "person" | "group" = "person") => ({
  workspaceId: name, name, role: "", kind, avatarColor: "#000", closed: new Set<string>(), messages,
});

test("Gün ifadesi gönderim gününe göre çözülür, belirsizse tahmin edilmez", () => {
  const day = (t: string) => statedDay(t, TUE);
  assert.equal(day("Teslimi cumaya çektik"), "2026-12-25");
  assert.equal(day("Teslim pazartesi günü"), "2026-12-28");
  assert.equal(day("Teslim cumartesi"), "2026-12-26");
  assert.equal(day("Sunum yarına kaldı"), "2026-12-23");
  assert.equal(day("Teslim 5 Ocak'ta"), "2027-01-05");
  assert.equal(day("Teslim 28.12 olsun"), "2026-12-28");
  assert.equal(day("Teslim pazartesiden cumaya alındı"), "2026-12-25");
  assert.equal(day("Teslim cuma değil pazartesi"), "2026-12-28");
  assert.equal(day("Teslim cuma ya da pazartesi"), null);
  assert.equal(day("Teslim salı"), "2026-12-29");
  assert.equal(day("Pazarlama sunumu hazır"), null);
  assert.equal(day("Teslim 31.02"), null);
  // Türkiye'de gece yarısından sonra gün değişmiştir.
  assert.equal(statedDay("Teslim yarın", "2026-12-22T21:30:00Z"), "2026-12-24");
});

test("Cevap verince bekleyen kalkar, eski arşiv ve teşekkür bekleyen sayılmaz", () => {
  const ask = msg("Sabit IP adresini paylaşır mısınız?", "2026-12-20T09:00:00Z");
  const brief = (messages: Message[]) => buildBrief([chat("Mert", messages)], NOW).waiting;
  assert.equal(brief([ask]).length, 1);
  const two = brief([ask, msg("Bir de SSL kimde?", TUE)])[0]!;
  assert.deepEqual([two.text, two.others.map((m) => m.text), two.since], ["Bir de SSL kimde?", [ask.body], ask.sentAt]);
  assert.equal(brief([ask, msg("Gönderdim", TUE, "outbound")]).length, 0);
  assert.equal(brief([{ ...ask, archived: true }]).length, 0);
  assert.equal(brief([ask, { ...msg("Gönderdim", TUE, "outbound"), failed: true }]).length, 1, "gitmeyen mesaj cevap sayılmaz");
  assert.equal(brief([msg("Teşekkürler")]).length, 0);
});

test("Soru olmayan önemli haber de görünür: kişide ve grupta", () => {
  const news = msg("Ahmet abiyi kaybettik");
  for (const kind of ["person", "group"] as const) {
    const [w] = buildBrief([chat("Aile", [msg("Selam"), news, msg("tamam"), msg("👍")], kind)], NOW).waiting;
    assert.equal(w!.text, news.body);
  }
  const later = { ...msg("Yarın öğlen", "2026-12-22T10:00:00Z") };
  assert.deepEqual(buildBrief([chat("A", [news]), chat("B", [later])], NOW).waiting.map((w) => w.who), ["B", "A"], "en yeni üstte");
});

test("Halledildi sohbetin o ana kadarki bütün mesajlarını kapsar, sonraki mesaj yeniden görünür", () => {
  const old = [msg("Bir"), msg("İki"), msg("Üç"), msg("Dört")];
  const handled = (messages: Message[]) => buildBrief([{ ...chat("A", messages), handledAt: TUE }], NOW).waiting;
  assert.equal(handled(old).length, 0);
  const [w] = handled([...old, msg("Beş", "2026-12-22T09:00:01Z")]);
  assert.deepEqual([w!.text, w!.others.length, w!.more], ["Beş", 0, 0]);
});

test("Çok mesaj birikirse son beşi görünür, eskide kalan soru kaybolmaz", () => {
  const [w] = buildBrief([chat("A", [msg("Kaçta geliyorsun"), msg("Bir"), msg("İki"), msg("Üç"), msg("Dört"), msg("Beş"), msg("Altı")])], NOW).waiting;
  assert.deepEqual([...w!.others.map((m) => m.text), w!.text, w!.more], ["Kaçta geliyorsun", "Üç", "Dört", "Beş", "Altı", 2]);
});

test("Önemli haber eskide kalsa da görünür ve soruya göre önceliklidir", () => {
  const [w] = buildBrief([chat("A", [msg("Ahmet abiyi kaybettik"), msg("Duydun mu"), ...["Bir", "İki", "Üç", "Dört", "Beş"].map((t) => msg(t))])], NOW).waiting;
  assert.equal(w!.news, true);
  assert.equal(w!.text, "Ahmet abiyi kaybettik");
  assert.deepEqual(w!.others.map((m) => m.text), ["İki", "Üç", "Dört", "Beş"]);
  assert.equal(buildBrief([chat("A", [msg("Selam")])], NOW).waiting[0]!.news, false);
});

test("Grupta haberin altına yazılanlar, haberi kimin ne zaman verdiğini değiştirmez", () => {
  const from = (senderName: string, body: string, at: string) => ({ ...msg(body, at), senderName });
  const all = [
    from("Kaan", "Selam", "2026-12-20T08:00:00Z"),
    from("Sekreterlik", "Yarınki sınav iptal", "2026-12-22T08:00:00Z"),
    from("Kaan", "ohh be", "2026-12-22T08:10:00Z"),
    from("Zeynep", "Diğeri aynı günde mi?", "2026-12-22T08:20:00Z"),
  ];
  const [w] = buildBrief([chat("Duyuru", all, "group")], NOW).waiting;
  assert.deepEqual([w!.who, w!.text, w!.since], ["Sekreterlik", "Yarınki sınav iptal", "2026-12-22T08:00:00Z"]);
  assert.deepEqual(w!.others.map((m) => m.who), ["Kaan", "Kaan", "Zeynep"]);
  assert.equal(w!.sentAt, "2026-12-22T08:20:00Z", "Halledildi son mesaja kadar kapsar");
});

test("İş haberi de öne çıkar, ama vefat haberinin önüne geçmez", () => {
  const work = msg("Toplantı yarın 10'a alındı");
  assert.equal(buildBrief([chat("A", [work, msg("Not alırsın")])], NOW).waiting[0]!.text, work.body);
  assert.equal(buildBrief([chat("A", [msg("Ahmet abiyi kaybettik"), work])], NOW).waiting[0]!.text, "Ahmet abiyi kaybettik");
});

test("Elle önemli işaretlenen mesaj öne çıkar, eskide kalsa ve tahmin başka mesajı seçse de görünür", () => {
  const mine = msg("Kırmızı kutu bende");
  const all = [mine, msg("Ahmet abiyi kaybettik"), ...["Bir", "İki", "Üç", "Dört", "Beş"].map((t) => msg(t))];
  const [w] = buildBrief([{ ...chat("A", all), marked: new Set([mine.id]) }], NOW).waiting;
  assert.deepEqual([w!.news, w!.marked, w!.text], [true, [mine.id], mine.body]);
  assert.deepEqual(buildBrief([chat("A", all)], NOW).waiting[0]!.marked, []);
  const answered = [mine, msg("Tamam geliyorum", "2026-12-22T10:00:00Z", "outbound")];
  assert.equal(buildBrief([{ ...chat("A", answered), marked: new Set([mine.id]) }], NOW).waiting.length, 0, "cevaplanan mesaj işaretli diye geri gelmez");
});

test("Farklı kişiler farklı gün derse uyarır; aynı kişi düzeltirse, sorarsa veya gün geçtiyse uyarmaz", () => {
  const conflicts = (...chats: ReturnType<typeof chat>[]) => buildBrief(chats, NOW).conflicts;
  const boss = chat("Selim", [msg("Teslimi cumaya çektik")]);
  // Cuma yazılan "pazartesi" 21 Aralık'tır ve geçmiştir.
  assert.equal(conflicts(boss, chat("Mert", [msg("Bizde teslim pazartesi görünüyor", "2026-12-18T09:00:00Z")])).length, 0);
  const two = conflicts(boss, chat("Mert", [msg("Bizde teslim pazartesi görünüyor")]));
  assert.deepEqual(two[0]!.sides.map((s) => s.day).sort(), ["2026-12-25", "2026-12-28"]);
  assert.equal(conflicts(boss, chat("Mert", [msg("Teslim pazartesi mi?")])).length, 0);
  assert.equal(conflicts(boss, chat("Mert", [msg("Toplantı pazartesi")])).length, 0);
  assert.equal(conflicts(chat("Selim", [msg("Teslim pazartesi", "2026-12-22T08:00:00Z"), msg("Teslim cuma")])).length, 0);
  assert.equal(conflicts(chat("Grup", [msg("Teslim cuma", TUE, "inbound", "A"), msg("Teslim pazartesi", TUE, "inbound", "B")], "group")).length, 1);
});

test("Grupta yazan kişinin görevi tanınır ve grubun adı görünür", () => {
  const news = buildBrief([
    { ...chat("Elif", []), role: "İK" },
    chat("Web Projesi", [msg("Metinler onaylandı", TUE, "inbound", "Elif"), msg("Logo onaylandı", TUE, "inbound", "Can")], "group"),
  ], NOW).news;
  assert.deepEqual(news.map((s) => [s.who, s.role, s.group]), [["Elif", "İK", "Web Projesi"], ["Can", "", "Web Projesi"]]);
});

test("Şirket kaydı: sohbetler tek yerde, başka şirkete sızmaz, kaldırınca mesajlar durur", async () => {
  const add = db.prepare(`INSERT INTO workspaces (id, whatsapp_group_name, matched_prefix, client_name, created_at) VALUES (?, ?, 'T', ?, ?)`);
  for (const id of ["ws_a", "ws_b", "ws_c"]) {
    add.run(id, `T - ${id}`, id, TUE);
    db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES (?, ?, ?, 'inbound', ?, ?)")
      .run(`msg_${id}`, id, id, `Teklifi gönderir misiniz ${id}?`, new Date(Date.now() - 3_600_000).toISOString());
  }
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: (await res.json()) as any };
  };
  const pick = (workspaceId: string) => ({ workspaceId, role: "IT", kind: "person" });

  assert.equal((await call("POST", "/companies", { name: " ", chats: [pick("ws_a")] })).status, 400);
  assert.equal((await call("POST", "/companies", { name: "ABC", chats: [] })).status, 400);
  assert.equal((await call("POST", "/companies", { name: "ABC", chats: [pick("yok")] })).status, 400);
  const loose = async () => (await call("GET", "/companies")).json.queue.filter((s: any) => !s.folder).map((s: any) => s.workspaceId).filter((w: string) => /^ws_[abc]$/.test(w)).sort();
  assert.deepEqual(await loose(), ["ws_a", "ws_b", "ws_c"], "klasör açmadan da cevap bekleyenler görünür");
  const made = await call("POST", "/companies", { name: "ABC", chats: [pick("ws_a"), pick("ws_b")] });
  assert.deepEqual(await loose(), ["ws_c"], "klasördeki sohbet iki kez sayılmaz");
  assert.equal(made.status, 201);
  const id = made.json.company.id as string;
  assert.equal(made.json.company.waiting, 2);
  assert.deepEqual(new Set(made.json.company.stream.map((m: any) => m.workspaceId)), new Set(["ws_a", "ws_b"]));

  const clash = await call("POST", "/companies", { name: "XYZ", chats: [pick("ws_c"), pick("ws_a")] });
  assert.equal(clash.status, 409);
  assert.equal((await call("GET", "/companies")).json.companies.length, 1, "reddedilen şirket yarım kalmaz");

  const row = async (w: string) => (await call("GET", "/companies")).json.queue.find((s: any) => s.workspaceId === w);
  assert.deepEqual([(await row("ws_a")).folder.name, (await row("ws_a")).important, (await row("ws_c")).important], ["ABC", false, false]);
  assert.equal((await call("PUT", "/workspaces/ws_c/important", { important: true })).status, 200);
  assert.equal((await row("ws_c")).important, true);
  const order = async () => (await call("GET", "/companies")).json.order.map((r: any) => r.key).filter((k: string) => !/^star:ws_(?![abc]$)/.test(k));
  const f = `folder:${id}`;
  assert.deepEqual(await order(), ["news", "star:ws_c", f, "rest"], "başlangıç sırası");
  const saved = await call("PUT", "/order", { keys: [f, "yok", "rest", f, "star:ws_c", "news"] });
  assert.equal(saved.status, 200);
  assert.deepEqual(await order(), [f, "rest", "star:ws_c", "news"], "kullanıcının sırası; bilinmeyen ve tekrar atılır");
  await call("PUT", "/workspaces/ws_a/important", { important: true });
  assert.deepEqual(await order(), [f, "rest", "star:ws_c", "star:ws_a", "news"], "yeni yıldızlı öbür yıldızlıların ardına girer");
  assert.equal((await call("GET", "/companies")).json.order.find((r: any) => r.key === "star:ws_a").name, "ABC - ws_a");
  for (const w of ["ws_a", "ws_c"]) await call("PUT", `/workspaces/${w}/important`, { important: false });
  assert.deepEqual(await order(), [f, "rest", "news"]);
  await call("PUT", "/workspaces/ws_a/important", { important: true });
  assert.equal((await order())[0], "star:ws_a", "ilk yıldızlı dibe düşmez");
  await call("PUT", "/workspaces/ws_a/important", { important: false });
  assert.equal((await call("PUT", "/order", { keys: [] })).status, 400);
  assert.equal((await call("PUT", "/workspaces/yok/important", { important: true })).status, 404);
  assert.equal((await call("PUT", "/workspaces/ws_a/profile", { manualNotes: "Kısa ve net cevap ister" })).status, 200);
  assert.deepEqual([(await row("ws_a")).tip, (await row("ws_b")).tip], ["Kısa ve net cevap ister", ""], "not başka kişide görünmez");

  assert.equal((await call("PUT", "/workspaces/ws_a/handled", { until: "dün" })).status, 400);
  assert.equal((await call("PUT", "/workspaces/yok/handled", { until: TUE })).status, 404);
  const unread = (w: string) => db.prepare("SELECT unread_count n FROM workspaces WHERE id = ?").get(w)!.n;
  db.exec("UPDATE workspaces SET unread_count = 1 WHERE id IN ('ws_a', 'ws_b')");
  assert.equal((await call("PUT", "/workspaces/ws_a/handled", { until: TUE.replace("2026", "2020") })).status, 200);
  assert.equal(unread("ws_a"), 1, "sonra gelen mesaj sayıda kalır");
  assert.equal((await call("PUT", "/workspaces/ws_a/handled", { until: (await row("ws_a")).sentAt })).status, 200);
  assert.deepEqual([unread("ws_a"), unread("ws_b")], [0, 1], "halledilenin sayısı silinir, başkasınınki durur");
  assert.equal((await call("GET", `/companies/${id}`)).json.company.waiting, 1);
  const edited = await call("PUT", `/companies/${id}`, { name: "ABC 2", chats: [pick("ws_b")] });
  assert.deepEqual(edited.json.company.chats.map((c: any) => c.workspaceId), ["ws_b"]);

  const label = (body: unknown, chat = "ws_b") => call("PUT", `/workspaces/${chat}/label`, body);
  const shown = async () => (await call("GET", `/companies/${id}`)).json.company.chats.map((c: any) => [c.name, c.role]);
  assert.equal((await label({ name: "Bizimkiler", role: "Aile" })).status, 200);
  assert.deepEqual(await shown(), [["Bizimkiler", "Aile"]]);
  await label({ name: "Bizim ev" });
  assert.deepEqual(await shown(), [["Bizim ev", "Aile"]], "gönderilmeyen açıklama silinmez");
  await label({ name: "" });
  assert.deepEqual(await shown(), [["T - ws_b", "Aile"]], "boş ad WhatsApp'taki ada döner");
  assert.equal((await label({ name: "x" }, "yok")).status, 404);
  assert.equal((await label({ name: "x".repeat(81) })).status, 400);

  const folders = async () => (await call("GET", "/companies")).json.companies.map((c: any) => [c.name, c.chats.map((x: any) => x.workspaceId)]);
  const move = (chat: string, folder: string | null) => call("PUT", `/workspaces/${chat}/folder`, { folder });
  assert.equal((await move("ws_c", id)).json.folder, id);
  assert.deepEqual(await folders(), [["ABC 2", ["ws_b", "ws_c"]]]);
  assert.deepEqual((await shown())[0], ["T - ws_b", "Aile"]);
  assert.equal((await move("ws_c", "yok")).status, 404);
  assert.equal((await move("yok", id)).status, 404);
  const own = (await move("ws_c", "new")).json.folder as string;
  assert.equal((await folders()).length, 2);
  assert.equal((await move("ws_c", null)).json.folder, null);
  assert.equal((await call("GET", `/companies/${own}`)).status, 404, "boşalan klasör kalmaz");
  assert.deepEqual(await folders(), [["ABC 2", ["ws_b"]]]);

  assert.equal((await call("DELETE", `/companies/${id}`)).status, 200);
  assert.equal((await call("GET", `/companies/${id}`)).status, 404);
  assert.equal(db.prepare("SELECT count(*) n FROM messages").get()!.n, 3);
});

test("Okul ve dernek konuları da özete girer, iki ayrı sınav çelişki sayılmaz", () => {
  const brief = (a: string, b: string) => buildBrief([chat("Ayşe", [msg(a)]), chat("Can", [msg(b)])], NOW);
  const exams = brief("Matematik sınavı cuma günü", "Fizik sınavı pazartesi");
  assert.deepEqual([exams.news.length, exams.conflicts.length], [2, 0]);
  assert.equal(brief("Genel kurul cumartesi", "Genel kurul pazar günü").conflicts.length, 1);
});
