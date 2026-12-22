import { useState } from "react";
import { Flag, ArrowUpRight, Check, ListPlus, Search } from "lucide-react";
import type { WorkspaceDetail, MemoryItem } from "../../shared/types";
import { api } from "../api";

const labels = {
  promise: "Söz",
  decision: "Karar",
  change: "Değişiklik",
  preference: "Tercih",
  request: "Talep",
  note: "Not",
};

export function MemoryPanel({
  ws,
  refresh,
  go,
}: {
  ws: WorkspaceDetail;
  refresh: () => Promise<void>;
  go: (id: string) => void;
}) {
  const [filter, setFilter] = useState("active");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const messages = new Map(ws.messages.map((m) => [m.id, m]));
  const items = ws.memory
    .filter((f) => {
      if (filter === "closed" ? f.state !== "closed" : f.state === "closed")
        return false;
      if (!["active", "closed", f.kind, f.state].includes(filter)) return false;
      const m = messages.get(f.messageId)!;
      return (m.senderName + " " + m.body)
        .toLocaleLowerCase("tr")
        .includes(query.trim().toLocaleLowerCase("tr"));
    })
    .sort(
      (a, b) => Number(b.state === "pinned") - Number(a.state === "pinned"),
    );
  async function update(item: MemoryItem, state: MemoryItem["state"] | "task") {
    setBusy(true);
    setStatus("");
    try {
      await api.memory(ws.id, item.messageId, state);
      await refresh();
      setStatus(
        state === "task"
          ? "Yapılacaklar listesine kaydedildi."
          : state === "closed"
            ? "Kapatıldı. Kapalı bölümünden geri alabilirsin."
            : "Hafıza güncellendi.",
      );
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mx-auto max-w-2xl">
      <header>
        <p className="text-sm text-dim">
          Mesajlardan ayıklanan istek, söz ve kararlar. Önemli işaretlediklerin üstte durur.
        </p>
        <div className="-ml-2.5 mt-3 flex flex-wrap">
          {Object.entries({
            active: "Açık",
            pinned: "Önemli",
            ...labels,
            closed: "Kapalı",
          }).map(([k, v]) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={`rounded-md px-2.5 py-1.5 text-sm ${filter === k ? "bg-act/10 font-semibold text-act" : "text-dim hover:bg-sub"}`}
            >
              {v}
            </button>
          ))}
        </div>
      </header>
      <div className="pt-3">
        <label className="flex items-center gap-2 rounded-md border border-line p-3 text-sm">
          <Search className="size-4 text-dim" />
          <input
            className="min-w-0 flex-1 outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kişi veya mesaj ara"
          />
          <span>{items.length}</span>
        </label>
        <p role="status" className="mt-2 text-xs text-act">
          {status}
        </p>
        {!items.length && (
          <p className="p-6 text-center text-sm text-dim">
            {ws.memory.length
              ? "Bu görünümde kayıt yok."
              : "Kararlar, talepler ve sözler burada görünür. Bir mesaja sağ tıklayıp “Önemli işaretle” dersen o da buraya gelir."}
          </p>
        )}
        {items.map((item) => {
          const m = messages.get(item.messageId)!;
          const pinned = item.state === "pinned";
          const task = ws.todos.find((t) => t.messageId === m.id);
          return (
            <article
              key={m.id}
              className="border-b border-line py-4 last:border-0"
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-md px-2 py-1 font-semibold ${item.kind === "change" ? "bg-waitbg text-wait2" : "bg-sub text-act2"}`}
                >
                  {labels[item.kind]}
                </span>
                <b>{m.direction === "outbound" ? "Biz" : m.senderName}</b>
                <button
                  className="ml-auto inline-flex items-center gap-1 text-dim underline"
                  onClick={() => go(m.id)}
                >
                  {new Date(m.sentAt).toLocaleString("tr-TR", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  <ArrowUpRight className="size-3" />
                </button>
              </div>
              <p className="my-3 whitespace-pre-wrap break-words text-sm leading-6">
                {m.body}
              </p>
              <div className="flex flex-wrap gap-2 text-xs font-medium text-act">
                {item.state !== "closed" && (
                  <>
                    <button
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg bg-sub px-3 py-2"
                      onClick={() =>
                        update(item, pinned ? "suggested" : "pinned")
                      }
                    >
                      <Flag
                        className="size-3"
                        fill={pinned ? "currentColor" : "none"}
                      />
                      {pinned ? "Önemli işaretini kaldır" : "Önemli işaretle"}
                    </button>
                    <button
                      disabled={busy || !!task}
                      className="inline-flex items-center gap-1 rounded-lg bg-sub px-3 py-2"
                      onClick={() => update(item, "task")}
                    >
                      <ListPlus className="size-4" />
                      {task
                        ? task.completed
                          ? "Yapıldı"
                          : "Yapılacaklarda"
                        : "Yapılacaklara ekle"}
                    </button>
                  </>
                )}
                <button
                  disabled={busy}
                  className="inline-flex items-center gap-1 px-2 py-2"
                  onClick={() =>
                    update(item, item.state === "closed" ? "suggested" : "closed")
                  }
                >
                  <Check className="size-3" />
                  {item.state === "closed" ? "Geri al" : "Kapat"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
