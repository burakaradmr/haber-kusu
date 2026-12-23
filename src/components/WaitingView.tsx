import { useState } from "react";
import { ArrowLeft, ArrowUpDown, Check, Flag, Star } from "lucide-react";
import type { Rank, Source, Waiting } from "../../shared/company";
import { api } from "../api";
import { readable } from "../../shared/media";
import { inFolder } from "../../shared/names";
import { btn, waited, Who } from "./ui";

interface Props {
  /** Bütün sohbetlerde bekleyenler, en yeni önce. */
  queue: Waiting[];
  /** Kullanıcının belirlediği sıra. */
  order: Rank[];
  onOrder: () => void;
  hasChats: boolean;
  loaded: boolean;
  onBack: () => void;
  onAdd: () => void;
  onFolder: (id: string) => void;
  onChat: (workspaceId: string, folder?: string) => void;
  onChanged: () => Promise<void>;
}

/** Uygulama açılınca ilk görülen ekran: cevap bekleyenler, kullanıcının belirlediği sırayla. */
export function WaitingView({ queue, order, onOrder, hasChats, loaded, onBack, onAdd, onFolder, onChat, onChanged }: Props) {
  const [error, setError] = useState("");

  async function run(job: () => Promise<unknown>) {
    try {
      await job();
      setError("");
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Bir sohbet, kullanıcının sırasında uyduğu ilk basamakta görünür; "Diğerleri" hiçbirine uymayanlardır.
  const fits = (r: Rank, w: Waiting) =>
    r.kind === "news" ? w.news : r.kind === "star" ? w.workspaceId === r.id : r.kind === "folder" ? w.folder?.id === r.id : false;
  const step = (w: Waiting) => order.find((r) => fits(r, w)) ?? order.find((r) => r.kind === "rest");
  const sections: { rank: Rank; items: Waiting[] }[] = [];
  for (const rank of order) {
    const items = queue.filter((w) => step(w) === rank);
    if (!items.length) continue;
    const last = sections.at(-1);
    // Art arda gelen yıldızlılar tek başlık altında durur.
    if (rank.kind === "star" && last?.rank.kind === "star") last.items.push(...items);
    else sections.push({ rank, items });
  }
  const list = (items: Waiting[], short = false) => (
    <WaitingList short={short} items={items} onOpen={(w) => onChat(w.workspaceId, w.folder?.id)} onDone={(w) => void run(() => api.handled(w.workspaceId, w.sentAt))} />
  );
  const title = "mb-1 text-sm font-semibold text-dim";

  return (
    <div className="flex h-full flex-col bg-panel">
      <header className="flex min-h-15 items-center gap-2 border-b border-line px-4 md:px-6">
        <button onClick={onBack} aria-label="Listeye dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
        <h1 className="flex-1 text-lg font-semibold">Cevap bekleyenler</h1>
        {hasChats && <button onClick={onOrder} className={btn.quiet}><ArrowUpDown className="size-4" /> Sırala</button>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 md:px-6">
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          {loaded && !hasChats && (
            <div className="max-w-prose">
              <h2 className="text-lg font-semibold">Mesaj bekleniyor</h2>
              <p className="mt-2 leading-relaxed text-ink2">
                Sana yazan kişiler kendiliğinden gelir, cevap yazmadıkların burada çıkar. Takip etmek istediğin grupları sen ekle.
              </p>
              <button onClick={onAdd} className={`${btn.primary} mt-4`}>Kişi veya grup ekle</button>
            </div>
          )}
          {loaded && hasChats && queue.length === 0 && <p className="text-ink2">Cevap yazmadığın kimse yok.</p>}
          {sections.map(({ rank, items }) => {
            const name = rank.kind === "star" ? "Yıldızlılar" : rank.name;
            return (
              <section key={rank.key} aria-label={name}>
                {rank.kind === "folder"
                  ? <button onClick={() => onFolder(rank.id!)} className={`${title} hover:text-ink hover:underline`}>{name}</button>
                  : (sections.length > 1 || rank.kind !== "rest") && <h2 className={title}>{name}</h2>}
                {list(items, rank.kind === "folder")}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function WaitingList({ items, short, onOpen, onDone }: {
  items: Waiting[];
  /** Klasörün adı başlıkta yazıyorsa satırda tekrar edilmez. */
  short?: boolean;
  onOpen: (w: Waiting) => void;
  onDone: (w: Waiting) => void;
}) {
  const name = (w: Waiting): Source => {
    const folder = short ? undefined : w.folder?.name;
    return w.group ? { ...w, group: inFolder(w.group, folder) } : { ...w, who: inFolder(w.who, folder) };
  };
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((w) => {
        const flag = (id: string) => w.marked.includes(id) && <Flag aria-label="Önemli" className="mr-1.5 inline size-3.5 fill-current align-[-0.1em] text-destructive" />;
        const main = <p className="mt-1 line-clamp-6 break-words leading-relaxed">{flag(w.messageId)}{readable(w.text)}</p>;
        return <li key={w.workspaceId} className="py-4">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0">
              {w.important && <Star aria-label="Önemli" className="mr-1 inline size-3.5 fill-current align-[-0.125em] text-wait" />}
              <Who s={name(w)} />
            </span>
            <span className="shrink-0 font-semibold text-wait">{waited(w.since)}</span>
          </div>
          {w.news && <p className="mt-0.5 text-sm font-semibold text-wait2">{w.marked.length ? "Önemli işaretledin" : "Önemli haber olabilir"}</p>}
          {w.tip && <p className="mt-0.5 line-clamp-2 text-sm text-dim">{w.tip}</p>}
          {w.more > 0 && <p className="mt-0.5 text-sm text-dim">{w.more} mesaj daha var</p>}
          {w.news && main}
          {w.others.map((m) => (
            <p key={m.id} className={`mt-1 line-clamp-2 break-words ${w.news ? "text-sm text-dim" : "leading-relaxed"}`}>
              {flag(m.id)}{(m.who !== w.who || (w.news && w.group)) && <span className="text-dim">{m.who}: </span>}{readable(m.text)}
            </p>
          ))}
          {!w.news && main}
          <div className="mt-2.5 flex gap-1.5">
            <button onClick={() => onOpen(w)} className={btn.primary}>{w.group ? "Grubu aç" : "Cevap yaz"}</button>
            <button onClick={() => onDone(w)} className={btn.quiet}><Check className="size-4" /> Halledildi</button>
          </div>
        </li>;
      })}
    </ul>
  );
}
