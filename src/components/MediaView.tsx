import { useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, Download, FileText, Folder, Images, MailOpen, Play, Search, Send, Star, Users } from "lucide-react";
import type { MediaItem, WorkspaceSummary } from "../../shared/types";
import type { CompanySummary, Rank } from "../../shared/company";
import { inFolder } from "../../shared/names";
import { api } from "../api";
import { FilterMenu, type FilterGroup } from "./controls";
import { download, isVideo, size, view, Viewer } from "./Media";
import { Avatar, btn, listTime, when } from "./ui";

export interface MediaFilter { folder?: string; time?: string; read?: string; type?: string; sender?: string; star?: string }

interface Props {
  workspaces: WorkspaceSummary[];
  folders: CompanySummary[];
  order: Rank[];
  /** Seçili sohbet; boş yazı hepsi. Hiç seçilmediyse dar ekranda liste, geniş ekranda hepsi görünür. */
  from?: string;
  docs: boolean;
  filter: MediaFilter;
  /** Sekme veya filtre değişti. */
  onView: (change: { docs?: boolean; filter?: MediaFilter }) => void;
  /** Soldan sohbet seçildi. */
  onPick: (from: string | undefined) => void;
  onBack: () => void;
  onMessage: (workspaceId: string, messageId: string) => void;
}

const STEP = 60;
const DAYS: Record<string, number> = { today: 0, week: 6, month: 29 };
const fold = (s: string) => s.toLocaleLowerCase("tr");
const isDoc = (f: MediaItem) => (f.kind ? f.kind === "document" : !/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm))$/.test(f.mimeType));
const amount = (files: MediaItem[]) => `${files.length} dosya | ${size(files.reduce((n, f) => n + f.sizeBytes, 0))}`;
const since = (days: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d.toISOString();
};

/** Bütün sohbetlerde gelip giden fotoğraf, video ve dosyalar: solda sohbetler, sağda içindekiler. */
export function MediaView({ workspaces, folders, order, from, docs, filter, onView, onPick, onBack, onMessage }: Props) {
  const [files, setFiles] = useState<MediaItem[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(STEP);
  const [open, setOpen] = useState<string | null>(null);

  // Yeni dosya inince liste kendiliğinden tazelenir.
  const total = workspaces.reduce((n, w) => n + w.fileCount, 0);
  useEffect(() => {
    let live = true;
    api.media().then(
      (r) => { if (live) { setFiles(r.files); setError(""); } },
      (e: Error) => { if (live) setError(e.message); },
    );
    return () => { live = false; };
  }, [total]);
  useEffect(() => setLimit(STEP), [from, docs, search, filter]);

  const folderOf = new Map(folders.flatMap((f) => f.chats.map((c) => [c.workspaceId, f] as const)));
  const chats = new Map(workspaces.map((w) => [w.id, { ...w, group: !!w.whatsappJid?.endsWith("@g.us"), name: inFolder(w.clientName, folderOf.get(w.id)?.name) }]));
  const q = fold(search.trim());
  const start = filter.time && since(DAYS[filter.time] ?? 0);
  const passes = (f: MediaItem) => {
    const chat = chats.get(f.workspaceId);
    return !!chat
      && (!filter.folder || folderOf.get(chat.id)?.id === filter.folder)
      && (!filter.type || chat.group === (filter.type === "group"))
      && (!filter.read || chat.unreadCount > 0 === (filter.read === "unread"))
      && (!filter.star || chat.important)
      && (!filter.sender || f.mine === (filter.sender === "me"))
      && (!start || f.createdAt >= start)
      && fold(`${chat.name} ${chat.whatsappGroupName} ${f.caption} ${f.note} ${isDoc(f) ? f.originalName : ""}`).includes(q);
  };
  const found = (files ?? []).filter(passes);
  const filtered = !!q || Object.values(filter).some(Boolean);

  const inChat = new Map<string, MediaItem[]>();
  for (const f of found) inChat.set(f.workspaceId, [...(inChat.get(f.workspaceId) ?? []), f]);
  const place = (id: string) => (chats.get(id)!.important ? order.findIndex((r) => r.key === `star:${id}`) : order.length);
  // Yıldızlılar önce, kalanı son gelen dosyaya göre: dosyalar zaten en yeniden başlıyor.
  const rows = [...inChat].sort(([a], [b]) => place(a) - place(b));

  const chosen = from ? chats.get(from) : undefined;
  const here = from ? inChat.get(from) ?? [] : found;
  const list = here.filter((f) => isDoc(f) === docs);
  const shown = list.slice(0, limit);

  const groups: FilterGroup[] = [
    ...(folders.length ? [{ key: "folder", label: "Klasör", icon: Folder, options: folders.map((f) => ({ value: f.id, label: f.name })) }] : []),
    { key: "time", label: "Zaman", icon: CalendarDays, options: [{ value: "today", label: "Bugün" }, { value: "week", label: "Son 7 gün" }, { value: "month", label: "Son 30 gün" }] },
    { key: "read", label: "Okunma durumu", icon: MailOpen, options: [{ value: "unread", label: "Okunmamış" }, { value: "read", label: "Okunmuş" }] },
    { key: "type", label: "Kişi veya grup", icon: Users, options: [{ value: "person", label: "Kişiler" }, { value: "group", label: "Gruplar" }] },
    { key: "sender", label: "Gönderen", icon: Send, options: [{ value: "them", label: "Bana gelenler" }, { value: "me", label: "Benim attıklarım" }] },
    { key: "star", label: "Yıldız", icon: Star, options: [{ value: "yes", label: "Yıldızlılar" }] },
  ];

  function who(f: MediaItem): string {
    const chat = chats.get(f.workspaceId)!;
    if (f.source === "upload") return `${chat.name}, sen ekledin`;
    if (chat.group) return `${f.mine ? "Sen" : f.uploadedBy}, ${chat.name}`;
    return f.mine ? `Sen, ${chat.name} sohbetinde` : chat.name;
  }

  const at = open ? list.findIndex((f) => f.id === open) : -1;
  const current = list[at];
  const step = (n: number) => (list[at + n] ? () => setOpen(list[at + n]!.id) : null);
  const row = (on: boolean) => `flex w-full items-center gap-3 rounded-md px-2.5 py-2.5 text-left ${on ? "lg:bg-act/10" : ""} hover:bg-sub`;
  const tab = (on: boolean) => `flex-1 rounded-md py-2 text-sm font-medium ${on ? "bg-panel text-ink shadow-sm" : "text-dim hover:text-ink"}`;
  const clear = () => { setSearch(""); onView({ filter: {} }); };

  return (
    <div className="flex h-full bg-panel">
      <section aria-label="Dosyası olan sohbetler" className={`${from === undefined ? "flex" : "hidden"} w-full flex-col border-line lg:flex lg:w-72 lg:shrink-0 lg:border-r`}>
        <header className="flex min-h-13 items-center gap-2 px-4 pt-1">
          <button onClick={onBack} aria-label="Listeye dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">Fotoğraf ve dosyalar</h1>
        </header>
        <div className="flex gap-2 border-b border-line px-4 pb-3">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-canvas px-3 focus-within:outline-2 focus-within:outline-act">
            <Search className="size-4 shrink-0 text-dim" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Kişi veya dosya ara" placeholder="Ara" className="h-10 w-full min-w-0 bg-transparent text-sm outline-none" />
          </label>
          <FilterMenu groups={groups} value={{ ...filter }} onChange={(v) => onView({ filter: v })} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <button onClick={() => onPick("")} aria-current={!from ? "true" : undefined} className={row(!from)}>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-act/10 text-act"><Images className="size-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">Bütün sohbetler</span>
              <span className="block text-[0.8125rem] text-dim">{files ? amount(found) : "Yükleniyor"}</span>
            </span>
          </button>
          {rows.length > 0 && <div className="mx-2.5 my-1.5 h-px bg-line" />}
          <ul>
            {rows.map(([id, items]) => {
              const chat = chats.get(id)!;
              return (
                <li key={id}>
                  <button onClick={() => onPick(id)} aria-current={from === id ? "true" : undefined} className={row(from === id)}>
                    <Avatar name={chat.clientName} color={chat.avatarColor} group={chat.group} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-semibold">
                        {chat.important && <Star aria-label="Önemli" className="size-3.5 shrink-0 fill-current text-wait" />}<span className="truncate">{chat.name}</span>
                      </span>
                      <span className="block text-[0.8125rem] text-dim">{amount(items)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-label={chosen?.name ?? "Bütün sohbetler"} className={`${from === undefined ? "hidden" : "flex"} min-w-0 flex-1 flex-col lg:flex`}>
        <header className="flex min-h-13 items-center gap-2 px-4 pt-1 lg:hidden">
          <button onClick={() => onPick(undefined)} aria-label="Sohbet listesine dön" className={`${btn.icon} -ml-2`}><ArrowLeft className="size-5" /></button>
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{chosen?.name ?? "Bütün sohbetler"}</h2>
        </header>
        <div className="px-4 pb-3 lg:pt-3">
          <div role="tablist" aria-label="Tür" className="flex gap-1 rounded-lg bg-canvas p-1">
            <button role="tab" aria-selected={!docs} onClick={() => onView({ docs: false })} className={tab(!docs)}>Medya</button>
            <button role="tab" aria-selected={docs} onClick={() => onView({ docs: true })} className={tab(docs)}>Dosyalar</button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          {error && <p role="alert" className="mb-4 text-sm text-bad">{error}</p>}
          {filtered && (
            <p className="mb-3 text-sm text-dim">Arama veya filtre açık, hepsi görünmüyor. <button onClick={clear} className="font-medium text-act underline underline-offset-2">Hepsini göster</button></p>
          )}
          {files && !list.length && (
            <p className="max-w-prose py-2 leading-relaxed text-ink2">
              {filtered ? (docs ? "Buna uyan dosya yok." : "Buna uyan fotoğraf veya video yok.")
                : `${docs ? "Henüz dosya yok." : "Henüz fotoğraf veya video yok."} Bundan sonra gelip gidenler burada birikir, eskiler WhatsApp'ta kalır.`}
            </p>
          )}
          {docs ? (
            <ul className="max-w-3xl divide-y divide-line">
              {shown.map((f) => (
                <li key={f.id} className="flex items-center gap-3 py-3">
                  <FileText className="size-6 shrink-0 text-dim" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{f.originalName}</p>
                    <p className="text-[0.8125rem] text-dim">{who(f)} · {when(f.createdAt)} · {size(f.sizeBytes)}</p>
                    {f.note && <p className="text-[0.8125rem] text-dim">{f.note}</p>}
                    {f.messageId && <button onClick={() => onMessage(f.workspaceId, f.messageId!)} className="mt-0.5 text-[0.8125rem] font-medium text-act underline-offset-2 hover:underline">Mesaja git</button>}
                  </div>
                  <a {...download(f)} aria-label={`${f.originalName} indir`} title="İndir" className={btn.icon}><Download className="size-5" /></a>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]">
              {shown.map((f) => (
                <li key={f.id}>
                  <button onClick={() => setOpen(f.id)} aria-label={`${isVideo(f) ? "Video" : "Fotoğraf"}, ${who(f)}, ${when(f.createdAt)}`} className="flex aspect-square w-full flex-col rounded-lg bg-canvas p-2 text-left hover:bg-line">
                    <span className="relative flex min-h-0 w-full flex-1 items-center justify-center">
                      {isVideo(f)
                        ? <video src={`${view(f)}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} className="max-h-full max-w-full rounded-sm" />
                        : <img src={view(f)} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full rounded-sm object-contain" />}
                      {isVideo(f) && <span className="absolute inset-0 flex items-center justify-center"><span className="flex size-10 items-center justify-center rounded-full bg-black/55 text-white"><Play className="ml-0.5 size-4.5 fill-current" /></span></span>}
                    </span>
                    <span className="flex w-full items-baseline justify-between gap-2 pt-1.5 text-xs text-dim">
                      <span className="truncate">{who(f)}</span>
                      <span className="shrink-0">{listTime(f.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.length > limit && <button onClick={() => setLimit(limit + STEP)} className={`${btn.plain} mt-4`}>Daha eskileri göster</button>}
        </div>
      </section>

      {current && (
        <Viewer file={current} title={`${who(current)} · ${when(current.createdAt)}`} showTitle caption={current.caption}
          onClose={() => setOpen(null)} onPrev={step(-1)} onNext={step(1)}>
          {current.messageId && <button onClick={() => onMessage(current.workspaceId, current.messageId!)} className="font-medium underline underline-offset-4">Mesaja git</button>}
        </Viewer>
      )}
    </div>
  );
}
