import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, CheckSquare, Flag, Folder, Pencil, Plus, Search, Trash2, Users } from "lucide-react";
import type { TaskItem, TaskStatus, WorkspaceSummary } from "../../shared/types";
import type { CompanySummary, Rank } from "../../shared/company";
import { inFolder } from "../../shared/names";
import { api } from "../api";
import { Confirm, FilterMenu, type FilterGroup } from "./controls";
import { dueText, isLate, STATUS, StatusButton, TaskDialog, TaskRow } from "./Tasks";
import { btn } from "./ui";
import { WorkspaceView } from "./WorkspaceView";

export interface TaskFilter { folder?: string; status?: string; due?: string; priority?: string; type?: string }

interface Props {
  workspaces: WorkspaceSummary[];
  folders: CompanySummary[];
  order: Rank[];
  /** Açık olan yapılacak. */
  open?: string;
  filter: TaskFilter;
  onFilter: (filter: TaskFilter) => void;
  onOpen: (id: string | undefined) => void;
  onBack: () => void;
  onFolder: (id: string) => void;
  onChanged: () => Promise<void>;
}

const fold = (s: string) => s.toLocaleLowerCase("tr");
const SECTIONS: TaskStatus[] = ["doing", "open", "done"];

/** Mesajlardan çıkan işler: solda hepsi, sağda açıldığı mesajla birlikte sohbet. */
export function TasksView({ workspaces, folders, order, open, filter, onFilter, onOpen, onBack, onFolder, onChanged }: Props) {
  const [tasks, setTasks] = useState<TaskItem[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [dialog, setDialog] = useState<TaskItem | "new" | null>(null);

  const load = useCallback(() => api.tasks().then((r) => { setTasks(r.tasks); setError(""); }, (e: Error) => setError(e.message)), []);
  // Sohbetler on saniyede bir tazelenir; liste onunla birlikte yenilenir.
  useEffect(() => { void load(); }, [load, workspaces]);
  const run = (job: () => Promise<unknown>) => void job().then(() => Promise.all([load(), onChanged()]), (e: Error) => setError(e.message));

  const folderOf = new Map(folders.flatMap((f) => f.chats.map((c) => [c.workspaceId, f] as const)));
  const chats = new Map(workspaces.map((w) => [w.id, { ...w, group: !!w.whatsappJid?.endsWith("@g.us"), name: inFolder(w.clientName, folderOf.get(w.id)?.name) }]));
  const q = fold(search.trim());
  const today = new Date().setHours(23, 59, 59, 999);
  const passes = (t: TaskItem) => {
    const chat = chats.get(t.workspaceId);
    const due = t.dueDate ? Date.parse(t.dueDate) : null;
    return !!chat
      && (!filter.folder || folderOf.get(chat.id)?.id === filter.folder)
      && (!filter.status || t.status === filter.status)
      && (!filter.type || chat.group === (filter.type === "group"))
      && (!filter.priority || t.priority === filter.priority)
      && (!filter.due || (filter.due === "none" ? due === null : filter.due === "late" ? isLate(t) : due !== null && due <= today + (filter.due === "week" ? 6 * 86_400_000 : 0)))
      && fold(`${chat.name} ${chat.whatsappGroupName} ${t.title} ${t.details} ${t.quote?.text ?? ""}`).includes(q);
  };
  // Tarihi yakın olan, sonra öncelikli olan, sonra yıldızlı kişiler; kalanı en yeni önce.
  const star = (t: TaskItem) => (chats.get(t.workspaceId)!.important ? order.findIndex((r) => r.key === `star:${t.workspaceId}`) : order.length);
  const rank = { yuksek: 0, normal: 1, dusuk: 2 };
  const found = (tasks ?? []).filter(passes).sort((a, b) =>
    (a.dueDate ? Date.parse(a.dueDate) : Infinity) - (b.dueDate ? Date.parse(b.dueDate) : Infinity) || rank[a.priority] - rank[b.priority] || star(a) - star(b));
  const filtered = !!q || Object.values(filter).some(Boolean);
  const doneOpen = showDone || filtered;

  const current = open ? (tasks ?? []).find((t) => t.id === open && chats.has(t.workspaceId)) : undefined;
  const groups: FilterGroup[] = [
    ...(folders.length ? [{ key: "folder", label: "Klasör", icon: Folder, options: folders.map((f) => ({ value: f.id, label: f.name })) }] : []),
    { key: "status", label: "Durum", icon: CheckSquare, options: SECTIONS.map((s) => ({ value: s, label: STATUS[s].label })) },
    { key: "due", label: "Son tarih", icon: CalendarDays, options: [{ value: "late", label: "Geçenler" }, { value: "today", label: "Bugüne kadar" }, { value: "week", label: "Bir hafta içinde" }, { value: "none", label: "Tarihi olmayanlar" }] },
    { key: "priority", label: "Öncelik", icon: Flag, options: [{ value: "yuksek", label: "Öncelikli" }, { value: "normal", label: "Normal" }, { value: "dusuk", label: "Acelesi yok" }] },
    { key: "type", label: "Kişi veya grup", icon: Users, options: [{ value: "person", label: "Kişiler" }, { value: "group", label: "Gruplar" }] },
  ];

  const remove = (t: TaskItem) => run(async () => { await api.deleteTodo(t.id); if (t.id === open) onOpen(undefined); });

  return (
    <div className="flex h-full bg-panel">
      <section aria-label="Yapılacaklar listesi" className={`${current ? "hidden" : "flex"} w-full flex-col border-line lg:flex lg:w-80 lg:shrink-0 lg:border-r`}>
        <header className="flex min-h-13 items-center gap-2 px-4 pt-1">
          <button onClick={onBack} aria-label="Listeye dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">Yapılacaklar</h1>
          {workspaces.length > 0 && <button onClick={() => setDialog("new")} aria-label="Yapılacak ekle" title="Yapılacak ekle" className={btn.icon}><Plus className="size-5" /></button>}
        </header>
        <div className="flex gap-2 border-b border-line px-4 pb-3">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md bg-canvas px-3 focus-within:outline-2 focus-within:outline-act">
            <Search className="size-4 shrink-0 text-dim" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Yapılacak veya kişi ara" placeholder="Ara" className="h-10 w-full min-w-0 bg-transparent text-sm outline-none" />
          </label>
          <FilterMenu groups={groups} value={{ ...filter }} onChange={onFilter} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {error && <p role="alert" className="mb-3 text-sm text-bad">{error}</p>}
          {filtered && <p className="mb-3 text-sm text-dim">Arama veya filtre açık, hepsi görünmüyor. <button onClick={() => { setSearch(""); onFilter({}); }} className="font-medium text-act underline underline-offset-2">Hepsini göster</button></p>}
          {tasks && !found.length && (filtered
            ? <p className="text-ink2">Buna uyan yapılacak yok.</p>
            : <Hint />)}
          {SECTIONS.map((s) => {
            const items = found.filter((t) => t.status === s);
            if (!items.length) return null;
            const folded = s === "done" && !doneOpen;
            return (
              <section key={s} aria-label={STATUS[s].label} className="mb-5">
                <h2 className="mb-2 flex items-center justify-between text-sm font-semibold text-dim">
                  <span>{STATUS[s].label} <span className="font-normal tabular-nums">{items.length}</span></span>
                  {s === "done" && !filtered && <button onClick={() => setShowDone(!showDone)} className="font-medium text-act">{showDone ? "Gizle" : "Göster"}</button>}
                </h2>
                {!folded && (
                  <ul className="space-y-2">
                    {items.map((t) => (
                      <li key={t.id}>
                        <TaskRow task={t} chat={chats.get(t.workspaceId)!.name} active={t.id === current?.id} onOpen={() => onOpen(t.id)}
                          onStatus={(status) => run(() => api.saveTask(t.id, { status }))} onEdit={() => setDialog(t)} onDelete={() => remove(t)} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </section>

      <section aria-label="Yapılacağın sohbeti" className={`${current ? "flex" : "hidden"} min-w-0 flex-1 flex-col lg:flex`}>
        {current ? (
          <>
            <div className="flex items-center gap-2 border-b border-line bg-sub px-3 py-2 md:px-5">
              <button onClick={() => onOpen(undefined)} aria-label="Yapılacaklar listesine dön" className={`${btn.icon} -ml-1 lg:hidden`}><ArrowLeft className="size-5" /></button>
              <div className="min-w-0 flex-1">
                <h2 className="line-clamp-2 break-words text-sm font-semibold">{current.title}</h2>
                {current.dueDate && <p className={`text-[0.8125rem] ${isLate(current) ? "font-semibold text-wait" : "text-dim"}`}>{dueText(current.dueDate)}{isLate(current) && ", geçti"}</p>}
              </div>
              <StatusButton label status={current.status} onChange={(status) => run(() => api.saveTask(current.id, { status }))} />
              <button onClick={() => setDialog(current)} aria-label="Düzenle" title="Düzenle" className={btn.icon}><Pencil className="size-4" /></button>
              <Confirm title="Yapılacak silinsin mi?" text="Mesaj sohbette kalır, yalnız bu yapılacak silinir." action="Sil" onConfirm={() => remove(current)}>
                <button aria-label="Sil" title="Sil" className={btn.icon}><Trash2 className="size-4" /></button>
              </Confirm>
            </div>
            <div className="min-h-0 flex-1">
              <WorkspaceView key={current.id} embedded workspaceId={current.workspaceId} message={current.messageId} folder={folderOf.get(current.workspaceId)}
                onBack={() => onOpen(undefined)} onFolder={onFolder} onChanged={async () => { await Promise.all([load(), onChanged()]); }} onRemoved={() => onOpen(undefined)} />
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-dim">
            {found.length > 0 ? "Soldan birine basınca hangi mesajdan çıktığı burada açılır." : ""}
          </div>
        )}
      </section>

      {dialog && (
        <TaskDialog task={dialog === "new" ? undefined : dialog} message={dialog !== "new" && dialog.quote && dialog.messageId ? { id: dialog.messageId, ...dialog.quote } : undefined}
          chats={[...chats.values()].map((c) => ({ value: c.id, label: c.name }))} onClose={() => setDialog(null)} onSaved={() => run(async () => {})} />
      )}
    </div>
  );
}

const Hint = () => (
  <div className="leading-relaxed text-ink2">
    <p className="font-semibold text-ink">Henüz yapılacak yok</p>
    <p className="mt-1">Sohbette bir mesaja sağ tıkla (telefonda basılı tut), “Yapılacak ekle” de. Hepsi burada toplanır, unutmazsın.</p>
  </div>
);
