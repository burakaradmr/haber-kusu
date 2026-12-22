import { useState } from "react";
import { CalendarDays, Flag, Folder, Images, ListTodo, MailOpen, MessageCircleReply, Plus, Search, Settings, Star, Users } from "lucide-react";
import { passesFilter, type ChatFilter } from "../../shared/chat-filter";
import type { WorkspaceSummary } from "../../shared/types";
import type { CompanySummary, Rank } from "../../shared/company";
import { ContextMenu, FilterMenu, type FilterGroup, type MenuItem } from "./controls";
import { readable } from "../../shared/media";
import { inFolder } from "../../shared/names";
import { Avatar, btn, listTime } from "./ui";

interface Props {
  workspaces: WorkspaceSummary[];
  folders: CompanySummary[];
  order: Rank[];
  /** Cevap bekleyen sohbetler. */
  waitingIds: Set<string>;
  loaded: boolean;
  waStatus: string;
  active: { view: string; id?: string };
  onWaiting: () => void;
  onTasks: () => void;
  onMedia: () => void;
  onFolder: (id: string) => void;
  onChat: (id: string) => void;
  onSettings: () => void;
  onAddChat: () => void;
  onAddFolder: () => void;
  /** Sağ tık menülerinin içeriği. */
  chatMenu: (w: WorkspaceSummary) => MenuItem[];
  folderMenu: (f: CompanySummary) => MenuItem[];
}

const fold = (s: string) => s.toLocaleLowerCase("tr");
const row = (on: boolean) =>
  `flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left data-[state=open]:bg-sub ${on ? "bg-act/10" : "hover:bg-sub"}`;

export function Sidebar({ workspaces, folders, order, waitingIds, loaded, waStatus, active, onWaiting, onTasks, onMedia, onFolder, onChat, onSettings, onAddChat, onAddFolder, chatMenu, folderMenu }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ChatFilter>({});
  const waiting = waitingIds.size;
  const filtering = Object.values(filter).some(Boolean);
  const q = fold(search.trim());
  const shownFolders = folders.filter((f) => fold([f.name, ...f.chats.map((c) => c.name)].join(" ")).includes(q));
  const inside = (id: string) => folders.find((f) => f.chats.some((c) => c.workspaceId === id));
  const folderOf = (id: string) => inside(id)?.name;
  const place = (w: WorkspaceSummary) => (w.important ? order.findIndex((r) => r.key === `star:${w.id}`) : Infinity);
  const chats = workspaces
    .filter((w) => fold(`${w.clientName} ${w.whatsappGroupName} ${inFolder(w.clientName, folderOf(w.id))}`).includes(q) && passesFilter(w, filter, { folder: inside(w.id)?.id, waiting: waitingIds.has(w.id) }))
    .sort((a, b) => (a.important || b.important ? place(a) - place(b) : 0) || (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
  const tasks = workspaces.reduce((n, w) => n + w.openTodoCount, 0);
  const connected = waStatus === "connected";
  const groups: FilterGroup[] = [
    ...(folders.length ? [{ key: "folder", label: "Klasör", icon: Folder, options: [...folders.map((f) => ({ value: f.id, label: f.name })), { value: "none", label: "Klasörü olmayanlar" }] }] : []),
    { key: "last", label: "Son mesaj", icon: CalendarDays, options: [{ value: "today", label: "Bugün" }, { value: "week", label: "Son 7 gün" }, { value: "month", label: "Son 30 gün" }, { value: "old", label: "Daha eski" }] },
    { key: "read", label: "Okunma durumu", icon: MailOpen, options: [{ value: "unread", label: "Okunmamış" }, { value: "read", label: "Okunmuş" }] },
    { key: "reply", label: "Cevap durumu", icon: MessageCircleReply, options: [{ value: "waiting", label: "Cevap bekleyenler" }, { value: "done", label: "Beklemeyenler" }] },
    { key: "type", label: "Kişi veya grup", icon: Users, options: [{ value: "person", label: "Kişiler" }, { value: "group", label: "Gruplar" }] },
    { key: "mark", label: "İşaret", icon: Flag, options: [{ value: "star", label: "Yıldızlılar" }, { value: "marked", label: "Önemli mesajı olanlar" }, { value: "todo", label: "Yapılacağı olanlar" }] },
  ];

  return (
    <nav aria-label="Klasörler ve sohbetler" className="flex h-full flex-col bg-panel">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3 md:hidden">
        <button onClick={onSettings} className="flex items-center gap-2 text-sm font-medium">
          <span className={`size-2 rounded-full ${connected ? "bg-act" : "bg-wait"}`} />
          {connected ? "WhatsApp bağlı" : "WhatsApp bağlı değil"}
        </button>
        <button onClick={onSettings} aria-label="Ayarlar" title="Ayarlar" className={`${btn.icon} ${active.view === "settings" ? "bg-act/10 text-act" : ""}`}>
          <Settings className="size-4.5" />
        </button>
      </div>
      <h1 className="hidden min-h-13 items-center px-4 pt-1 text-lg font-semibold md:flex">Sohbetler</h1>
      <div className="flex gap-2 px-3 md:border-b md:border-line md:px-4 md:pb-3">
      <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-canvas px-3 focus-within:outline-2 focus-within:outline-act">
        <Search className="size-4 shrink-0 text-dim" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Klasör veya sohbet ara"
          placeholder="Ara"
          className="h-10 w-full min-w-0 bg-transparent text-sm outline-none"
        />
      </label>
      <FilterMenu groups={groups} value={{ ...filter }} onChange={setFilter} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-6 pt-3">
        <div className="mb-4 md:hidden">
        <button onClick={onWaiting} aria-current={active.view === "waiting" ? "page" : undefined} className={row(active.view === "waiting")}>
          <MessageCircleReply className={`size-5 ${waiting ? "text-wait" : "text-dim"}`} />
          <span className="flex-1 text-sm font-semibold">Cevap bekleyenler</span>
          {waiting > 0 && <span className="text-sm font-semibold tabular-nums text-wait">{waiting}</span>}
        </button>
        <button onClick={onTasks} aria-current={active.view === "tasks" ? "page" : undefined} className={row(active.view === "tasks")}>
          <ListTodo className={`size-5 ${active.view === "tasks" ? "text-act" : "text-dim"}`} />
          <span className="flex-1 text-sm font-semibold">Yapılacaklar</span>
          {tasks > 0 && <span className="text-sm font-semibold tabular-nums text-dim">{tasks}</span>}
        </button>
        <button onClick={onMedia} aria-current={active.view === "media" ? "page" : undefined} className={row(active.view === "media")}>
          <Images className={`size-5 ${active.view === "media" ? "text-act" : "text-dim"}`} />
          <span className="flex-1 text-sm font-semibold">Fotoğraf ve dosyalar</span>
        </button>
        </div>

        {!filtering && folders.length > 0 && <div className="flex items-center justify-between pl-2.5">
          <h2 className="text-sm font-semibold text-dim">Klasörler</h2>
          <button onClick={onAddFolder} aria-label="Klasör ekle" title="Klasör ekle" className={btn.icon}>
            <Plus className="size-4.5" />
          </button>
        </div>}
        {!filtering && <ul className={folders.length ? "mb-4" : ""}>
          {shownFolders.map((f) => {
            const on = active.view === "company" && active.id === f.id;
            return (
              <li key={f.id}>
                <ContextMenu items={folderMenu(f)}><button onClick={() => onFolder(f.id)} aria-current={on ? "page" : undefined} className={row(on)}>
                  <Folder className={`size-5 shrink-0 ${on ? "text-act" : "text-dim"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{f.name}</span>
                    <span className="block truncate text-[0.8125rem] text-dim">{f.chats.map((c) => c.name).join(", ")}</span>
                  </span>
                  {f.waiting > 0 && (
                    <span className="text-sm font-semibold tabular-nums text-wait" title={`${f.waiting} kişi cevap bekliyor`}>{f.waiting}</span>
                  )}
                </button></ContextMenu>
              </li>
            );
          })}
        </ul>}

        <div className="flex items-center justify-between pl-2.5">
          <h2 className="text-sm font-semibold text-dim">{filtering ? `${chats.length} sohbet bulundu` : "Sohbetler"}</h2>
          <button onClick={onAddChat} aria-label="Kişi veya grup ekle" title="Kişi veya grup ekle" className={btn.icon}>
            <Plus className="size-4.5" />
          </button>
        </div>
        <ul>
          {chats.map((w) => {
            const on = active.view === "workspace" && active.id === w.id;
            return (
              <li key={w.id}>
                <ContextMenu items={chatMenu(w)}><button onClick={() => onChat(w.id)} aria-current={on ? "page" : undefined} className={row(on)}>
                  <Avatar name={w.clientName} color={w.avatarColor} group={!!w.whatsappJid?.endsWith("@g.us")} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1 text-sm font-semibold">{w.important && <Star aria-label="Önemli" className="size-3.5 shrink-0 fill-current text-wait" />}<span className="truncate">{inFolder(w.clientName, folderOf(w.id))}</span></span>
                      <span className={`shrink-0 text-xs ${w.unreadCount ? "font-semibold text-act" : "text-dim"}`}>{listTime(w.lastMessageAt)}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[0.8125rem] text-dim">{w.lastMessagePreview ? readable(w.lastMessagePreview) : "Henüz mesaj yok"}</span>
                      {(w.markedCount > 0 || w.openTodoCount > 0) && (
                        <span className="ml-auto flex shrink-0 items-center gap-1.5">
                          {w.openTodoCount > 0 && <ListTodo role="img" aria-label={`${w.openTodoCount} yapılacak`} className="size-4 text-dim" />}
                          {w.markedCount > 0 && <Flag role="img" aria-label={`${w.markedCount} önemli mesaj`} className="size-3.5 fill-current text-destructive" />}
                        </span>
                      )}
                      {w.unreadCount > 0 && (
                        <span className="min-w-5 shrink-0 rounded-full bg-act px-1.5 text-center text-xs font-semibold leading-5 text-onact">{w.unreadCount}</span>
                      )}
                    </span>
                  </span>
                </button></ContextMenu>
              </li>
            );
          })}
        </ul>
        {loaded && chats.length === 0 && (
          <p className="px-2.5 py-2 text-sm text-dim">{filtering ? <>Buna uyan sohbet yok. <button onClick={() => { setFilter({}); setSearch(""); }} className="font-medium text-act underline underline-offset-2">Hepsini göster</button></> : q ? "Bu adla sohbet yok." : "Yazıştığın kişiler ve eklediğin gruplar burada görünür."}</p>
        )}
        {loaded && !q && !filtering && folders.length === 0 && workspaces.length > 1 && (
          <button onClick={onAddFolder} className="mt-2 flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm text-dim hover:bg-sub hover:text-ink">
            <Folder className="size-5" /> Birkaçını bir klasörde topla
          </button>
        )}
      </div>
    </nav>
  );
}
