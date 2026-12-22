import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../digest.js";

const rows = Array.from({ length: 237 }, (_, i) => ({
  id: "m" + i,
  time: "2026-12-21",
  sender: "Öğrenci",
  body:
    i === 236
      ? "Sınav perşembeye alındı"
      : i === 0
        ? "Sınav salı"
        : "Mesaj " + i + " ".repeat(120),
}));

test("Tüm parçalar iki kez incelenir ve değişiklikler kaynaklarıyla birleştirilir", async () => {
  const seen: number[] = [],
    checked: number[] = [];
  const result = await summarize(rows, async (_, raw) => {
    const data = JSON.parse(raw);
    const batch = data.messages ?? data;
    if (batch[0].kind)
      return JSON.stringify({
        items: [
          { kind: "important", text: "Sınav perşembe", sources: [0, 236] },
        ],
      });
    for (const row of batch) (data.messages ? checked : seen).push(row.index);
    return JSON.stringify({
      items: [
        {
          kind: "important",
          text: "Duyuru",
          sources: [batch[0].index, batch.at(-1).index],
        },
      ],
    });
  });
  assert.deepEqual(
    seen,
    rows.map((_, i) => i),
  );
  assert.deepEqual(checked, seen);
  assert.equal(result.mode, "ai");
  assert.deepEqual(result.items[0].sources, ["m0", "m236"]);
});
test("Geçersiz kaynakta tüm aralık yerel olarak korunur", async () => {
  const result = await summarize(rows, async () =>
    JSON.stringify({
      items: [{ kind: "detail", text: "Yanlış", sources: [999] }],
    }),
  );
  assert.equal(result.mode, "local");
  assert.deepEqual(
    result.items.flatMap((x) => x.sources),
    rows.map((r) => r.id),
  );
});

test("Yerel modelin metnini değil seçtiği kaynakları gösterir", async () => {
  const { deviceDigest } = await import("../digest.js");
  const input = ["Sınav salı","Tamam","Düzeltme: Sınav perşembe","Tamam"].map((body,i)=>({...rows[i],body}));
  const result=await deviceDigest(input,async()=>"[0,2,999]");
  assert.equal(result.mode,"device");
  assert.ok(result.overview?.startsWith("• Düzeltme: Sınav perşembe"));
  assert.equal(result.items.find(x=>x.kind==="chat")?.sources.length,2);
  assert.equal((await deviceDigest(input,async()=>"yanlış")).mode,"local");
});
