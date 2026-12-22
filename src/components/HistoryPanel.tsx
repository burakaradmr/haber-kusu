import { useState } from "react";
import { parseExport } from "../../shared/chat-export";
import type { WorkspaceDetail } from "../../shared/types";
import { api } from "../api";
import { Select } from "./controls";
import { DigestPanel } from "./DigestPanel";

async function chatText(file: File) {
  const limit = 8 * 1024 * 1024;
  if (file.size > limit) throw Error("En fazla 8 MB, medyasız bir sohbet seç.");
  if (!/\.zip$/i.test(file.name)) return file.text();
  const { Unzip, UnzipInflate } = await import("fflate");
  let count = 0,
    size = 0;
  const parts: string[] = [];
  const decoder = new TextDecoder();
  const zip = new Unzip((entry) => {
    if (!/\.txt$/i.test(entry.name) || entry.name.startsWith("__MACOSX/"))
      return;
    if (++count > 1) throw Error("Tek bir sohbet metni seç.");
    entry.ondata = (err, bytes, final) => {
      if (err) throw err;
      size += bytes.length;
      if (size > limit) throw Error("Açılmış sohbet 8 MB sınırını aşıyor.");
      parts.push(decoder.decode(bytes, { stream: !final }));
    };
    entry.start();
  });
  zip.register(UnzipInflate);
  const data = new Uint8Array(await file.arrayBuffer());
  for (let i = 0; i < data.length; i += 4096)
    zip.push(data.subarray(i, i + 4096), i + 4096 >= data.length);
  return parts.join("");
}

export function HistoryPanel({
  ws,
  reload,
  onChanged,
}: {
  ws: WorkspaceDetail;
  reload: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const [preview, setPreview] = useState<{
    text: string;
    names: string[];
    count: number;
  }>();
  const [self, setSelf] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const count = ws.messages.filter((m) => m.archived).length;
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="border-t border-line text-sm">
      <summary className="cursor-pointer px-5 py-3 font-semibold">
        Sohbet geçmişi · {count} arşiv mesajı
      </summary>
      <div className="space-y-3 px-5 pb-4 leading-relaxed text-dim">
        <p>
          Okunma bilgisi olmayan eski mesajlar arşivde kalır. Okunmamış sayın
          değişmez.
        </p>
        {ws.whatsappJid && (
          <button
            disabled={busy}
            className="rounded-lg border border-line px-3 py-2 font-semibold"
            onClick={() =>
              run(async () => setNote((await api.history(ws.id)).note))
            }
          >
            Telefondan önceki mesajları iste
          </button>
        )}
        <p>
          Alternatif olarak WhatsApp’ta bu sohbeti medya olmadan dışa aktar.
          Türkçe tarihli TXT veya ZIP dosyasını seç. Saatler Türkiye saatine
          göre okunur.
        </p>
        <input
          aria-label="WhatsApp geçmişi"
          disabled={busy}
          className="w-full file:mr-2 file:rounded-lg file:bg-sub file:p-2"
          type="file"
          accept=".txt,.zip"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              void run(async () => {
                setPreview(undefined);
                setSelf("");
                const text = await chatText(file);
                const rows = parseExport(text);
                if (!rows.length)
                  throw Error(
                    "Bu dosyada okunabilir WhatsApp mesajı bulunamadı.",
                  );
                setPreview({
                  text,
                  names: [...new Set(rows.map((r) => r.sender))],
                  count: rows.length,
                });
              });
          }}
        />
        {preview && (
          <div className="space-y-2 rounded-md bg-sub p-3">
            <p>
              <b>{preview.count} mesaj</b> · {preview.names.length} katılımcı.
              Dosyanın <b>{ws.whatsappGroupName}</b> sohbetine ait olduğunu
              kontrol et.
            </p>
            <Select
              label="Dosyadaki adın"
              value={self}
              onChange={setSelf}
              options={[
                { value: "", label: "Dosyadaki adını seç" },
                { value: "-", label: "Mesajım yok" },
                ...preview.names.map((n, i) => ({ value: String(i), label: n })),
              ]}
            />
            <button
              disabled={!self || busy}
              className="rounded-lg bg-act px-3 py-2 text-onact disabled:opacity-50"
              onClick={() =>
                run(async () => {
                  const data = new FormData();
                  data.set("self", preview.names[Number(self)] || "");
                  data.set("group", ws.whatsappGroupName);
                  data.set("chat", new Blob([preview.text]), "chat.txt");
                  const res = await api.archive(ws.id, data);
                  setNote(res.count + " yeni mesaj arşive kaydedildi.");
                  setPreview(undefined);
                  await reload();
                  await onChanged();
                })
              }
            >
              Bu sohbete aktar
            </button>
          </div>
        )}
        <p role="status">{busy ? "İşleniyor…" : note}</p>
      </div>
      <DigestPanel
        key={count}
        archive
        ws={ws}
        reload={reload}
        onChanged={onChanged}
      />
    </details>
  );
}
