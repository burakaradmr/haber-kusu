import { useState } from "react";
import {
  ArrowDownRight,
  ListCollapse,
  CheckCheck,
  LoaderCircle,
} from "lucide-react";
import { api } from "../api";
import type { Digest, WorkspaceDetail } from "../../shared/types";

const sections = [
  ["important", "Önemli gelişmeler"],
  ["detail", "İnce detaylar"],
  ["task", "Yapılacaklar"],
  ["file", "Dosyalar ve bağlantılar"],
  ["chat", "Genel sohbet"],
] as const;

export function DigestPanel({
  ws,
  reload,
  onChanged,
  archive = false,
}: {
  ws: WorkspaceDetail;
  archive?: boolean;
  reload: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const [result, setResult] = useState<Digest>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(true);
  if (
    !(archive
      ? ws.messages.some((m) => m.archived && m.direction === "inbound")
      : ws.unreadCount) &&
    !result
  )
    return null;
  async function run(read = false) {
    setBusy(true);
    setError("");
    try {
      if (read) {
        const through = result?.through ?? ws.lastInboundId;
        if (!through) return;
        await api.markRead(ws.id, through);
        setResult(undefined);
        await onChanged();
      } else {
        setResult(
          await (archive ? api.archiveDigest(ws.id) : api.digest(ws.id)),
        );
        setOpen(true);
      }
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const messages = new Map(ws.messages.map((m) => [m.id, m]));
  function jump(id: string) {
    const el = document.getElementById("message-" + id);
    if (!el) {
      setError("Kaynak yüklenemedi. Sohbeti yeniden aç.");
      return;
    }
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center" });
    el.animate(
      [{ background: "var(--flash)" }, { background: "transparent" }],
      1800,
    );
  }
  return (
    <section
      className="border-b border-line px-4 py-2.5 text-sm md:px-5"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          disabled={busy}
          onClick={() => run()}
          className="flex items-center gap-2 rounded-md border border-line px-3 py-1.5 font-medium hover:bg-sub disabled:opacity-70"
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <ListCollapse className="size-4" />
          )}
          {busy
            ? "İşleniyor…"
            : result
              ? "Özeti yenile"
              : archive
                ? "Arşivi özetle"
                : ws.unreadCount + " okunmamış mesajı özetle"}
        </button>
        {result ? (
          <button aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Özeti gizle" : "Özeti göster"}
          </button>
        ) : archive ? null : (
          <button
            disabled={busy}
            className="text-xs font-semibold text-act2"
            onClick={() => run(true)}
          >
            Okundu işaretle
          </button>
        )}
      </div>
      {!result && (
        <p className="mt-2 text-xs text-dim">
          {ws.localModel
            ? "Özet bu sunucuda hazırlanır."
            : "Özetleme, mesajları ayarlı yapay zekâ sağlayıcısına gönderebilir."}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-bad">
          {error}
        </p>
      )}
      {result && open && (
        <article className="mt-3 max-h-[55vh] overflow-y-auto">
          <strong>
            {result.count} mesaj ·{" "}
            {result.mode === "device"
              ? "Öne çıkan mesajlar · Gemma"
              : result.mode === "local"
                ? "Yerel gruplama"
                : "Sohbet özeti"}
          </strong>
          {result.overview && (
            <div className="my-3 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-sub p-3">
              {result.overview}
            </div>
          )}
          {result.overview && (
            <small>
              Düzeltmeler önce gösterilir. Aşağıda eski duyurular da
              bulunabilir.
            </small>
          )}
          {result.mode === "local" && (
            <p className="my-2 text-xs text-wait2">
              Yapay zekâ özeti alınamadı. Benzer mesajlar bir arada
              gösteriliyor. Değişen bilgileri kaynaklardan kontrol et.
            </p>
          )}
          {!archive && ws.unreadCount > result.count && (
            <p>
              {ws.unreadCount - result.count} yeni mesaj bu özete dahil değil.
            </p>
          )}
          <div className="max-h-[45vh] overflow-auto">
            {sections.map(([kind, title]) => {
              const items = result.items.filter((n) => n.kind === kind);
              if (!items.length) return null;
              return (
                <div key={kind} className="mt-4">
                  <h3 className="mb-1 font-semibold">
                    {title}
                  </h3>
                  {items.map((item, i) => (
                    <div
                      key={i}
                      className="border-b border-line py-2 break-words"
                    >
                      {item.text}{" "}
                      {item.sources.map((id, j) => {
                        const m = messages.get(id);
                        if (j > 0 && result.mode !== "ai") return null;
                        return (
                          <button
                            key={id}
                            onClick={() => jump(id)}
                            title={m?.senderName}
                            className="inline-flex items-center gap-1 rounded-md bg-sub px-2 py-1 text-xs text-act2"
                          >
                            <ArrowDownRight className="size-3" />
                            {m
                              ? new Date(m.sentAt).toLocaleString("tr-TR", {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "Kaynak"}
                            {result.mode !== "ai" && item.sources.length > 1
                              ? " · " + item.sources.length + " mesaj"
                              : ""}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
          {!archive && (
            <button
              disabled={busy}
              onClick={() => run(true)}
              className="mt-4 flex items-center gap-2 font-semibold text-act"
            >
              <CheckCheck className="size-4" />
              {result.count} mesajı okundu işaretle
            </button>
          )}
        </article>
      )}
    </section>
  );
}
