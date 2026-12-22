import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { CalendarDays, Check, Circle, CircleCheck, CircleDot, MessageSquare, Pencil, Trash2, type LucideIcon } from "lucide-react";
import type { TaskItem, TaskStatus, TodoItem } from "../../shared/types";
import { api } from "../api";
import { cn } from "../lib/utils";
import { ContextMenu, DateTime, field, menuBox, menuItem, Modal, Select, type Option } from "./controls";
import { btn } from "./ui";

export const STATUS: Record<TaskStatus, { label: string; icon: LucideIcon; color: string }> = {
  open: { label: "Açık", icon: Circle, color: "text-dim" },
  doing: { label: "Yapılıyor", icon: CircleDot, color: "text-wait" },
  done: { label: "Bitti", icon: CircleCheck, color: "text-act" },
};
const STATUSES = Object.keys(STATUS) as TaskStatus[];

const two = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
/** Saati önemli olmayan gün: o günün sonu. */
const endOfDay = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(23, 59, 0, 0);
  return d;
};

export const isLate = (t: TodoItem) => t.status !== "done" && !!t.dueDate && Date.parse(t.dueDate) < Date.now();

export function dueText(iso: string): string {
  const d = new Date(iso);
  const days = Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days === 0 ? "Bugün" : days === 1 ? "Yarın" : days === -1 ? "Dün" : d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  const wholeDay = iso.length <= 10 || (d.getHours() === 23 && d.getMinutes() === 59);
  return wholeDay ? day : `${day} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Daireye basınca açılan durum seçimi. */
export function StatusButton({ status, onChange, label = false }: { status: TaskStatus; onChange: (s: TaskStatus) => void; label?: boolean }) {
  const now = STATUS[status];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={`Durum: ${now.label}`} title={now.label} className={label ? btn.plain : cn(btn.icon, "size-8")}>
        <now.icon className={cn("size-4.5", now.color)} />{label && now.label}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={cn(menuBox, "min-w-40 p-1")}>
          <DropdownMenu.RadioGroup value={status} onValueChange={(v) => onChange(v as TaskStatus)}>
            {STATUSES.map((s) => {
              const { icon: Icon, label: text, color } = STATUS[s];
              return (
                <DropdownMenu.RadioItem key={s} value={s} className={menuItem}>
                  <Icon className={cn("size-4.5 shrink-0", color)} /> <span className="flex-1">{text}</span>
                  <DropdownMenu.ItemIndicator><Check className="size-4 text-act" /></DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function TaskRow({ task, chat, active = false, onOpen, onStatus, onEdit, onDelete, onMessage }: {
  task: TodoItem;
  /** Bütün sohbetler bir aradayken kimin sohbeti olduğu. */
  chat?: string;
  active?: boolean;
  onOpen: () => void;
  onStatus: (s: TaskStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  onMessage?: () => void;
}) {
  const late = isLate(task);
  return (
    <ContextMenu items={[
      ...(onMessage ? [{ label: "Mesaja git", icon: MessageSquare, run: onMessage }] : []),
      { label: "Düzenle", icon: Pencil, run: onEdit },
      "line",
      { label: "Sil", icon: Trash2, danger: true, run: onDelete },
    ]}>
      <div className={cn("flex items-start gap-1.5 rounded-lg border border-line bg-panel py-2 pl-1.5 pr-3 data-[state=open]:bg-sub", active ? "lg:border-act lg:bg-act/5" : "hover:bg-sub")}>
        <StatusButton status={task.status} onChange={onStatus} />
        <button type="button" onClick={onOpen} aria-current={active ? "true" : undefined} className="min-w-0 flex-1 py-1 text-left">
          {chat && <span className="block truncate text-[0.8125rem] text-dim">{chat}</span>}
          <span className={cn("line-clamp-3 break-words text-sm font-semibold", task.status === "done" && "font-normal text-dim line-through")}>{task.title}</span>
          {task.details && <span className="mt-0.5 line-clamp-2 break-words text-[0.8125rem] text-dim">{task.details}</span>}
          {(task.dueDate || task.priority !== "normal") && (
            <span className="mt-1 flex flex-wrap items-center gap-x-3 text-[0.8125rem] text-dim">
              {task.dueDate && <span className={cn("inline-flex items-center gap-1", late && "font-semibold text-wait")}><CalendarDays className="size-3.5" />{dueText(task.dueDate)}{late && ", geçti"}</span>}
              {task.priority === "yuksek" && <span className={task.status === "done" ? "" : "font-semibold text-wait2"}>Öncelikli</span>}
              {task.priority === "dusuk" && <span>Acelesi yok</span>}
            </span>
          )}
        </button>
      </div>
    </ContextMenu>
  );
}

/** Yeni yapılacak veya var olanın düzenlenmesi. */
export function TaskDialog({ task, chat, chatName, chats, message, onClose, onSaved }: {
  task?: TodoItem;
  /** Yeni açılırken hangi sohbete; verilmezse listeden seçilir. */
  chat?: string;
  /** Sohbetin dışından açıldıysa kimin için olduğu yazılır. */
  chatName?: string;
  chats?: Option[];
  message?: { id: string } & NonNullable<TaskItem["quote"]>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [where, setWhere] = useState(chat ?? chats?.[0]?.value ?? "");
  const [priority, setPriority] = useState<string>(task?.priority ?? "normal");
  const [due, setDue] = useState(task?.dueDate ? "pick" : "");
  const [date, setDate] = useState(() => local(task?.dueDate ? new Date(task.dueDate) : endOfDay(1)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Ne yapılacağını yaz.");
    const at = due === "pick" ? new Date(date) : due ? endOfDay(Number(due)) : null;
    const change = { title: title.trim(), priority: priority as TodoItem["priority"], dueDate: at?.toISOString() ?? null };
    setBusy(true);
    try {
      if (task) await api.saveTask(task.id, change);
      else await api.addTodo(where, { ...change, messageId: message?.id });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const label = "block text-sm font-medium";
  return (
    <Modal title={task ? "Yapılacağı düzenle" : "Yapılacak ekle"} onClose={onClose}>
      <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 pt-1">
          <label className={label}>Ne yapılacak?
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={240} placeholder="Ör. Notları gönder" className={cn(field, "mt-1.5 font-normal")} />
          </label>
          {chatName && <p className="text-sm text-dim">Sohbet: <span className="font-medium text-ink">{chatName}</span></p>}
          {message && (
            <blockquote className="rounded-md border-l-3 border-line bg-sub px-3 py-2 text-sm">
              <span className="block font-semibold">{message.mine ? "Sen" : message.who}</span>
              <span className="line-clamp-4 whitespace-pre-wrap break-words text-ink2">{message.text}</span>
            </blockquote>
          )}
          {!task && !chat && chats && (
            <div className={label}>Kimin için?<Select label="Kimin için?" value={where} options={chats} onChange={setWhere} className="mt-1.5 font-normal" /></div>
          )}
          <div className={label}>Ne zamana kadar?
            <Select label="Ne zamana kadar?" value={due} onChange={setDue} className="mt-1.5 font-normal"
              options={[{ value: "", label: "Tarih yok" }, { value: "0", label: "Bugün" }, { value: "1", label: "Yarın" }, { value: "7", label: "Bir hafta içinde" }, { value: "pick", label: "Tarih seç" }]} />
            {due === "pick" && <DateTime label="Tarih ve saat" value={date} onChange={setDate} className="mt-2 font-normal" />}
          </div>
          <div className={label}>Öncelik
            <Select label="Öncelik" value={priority} onChange={setPriority} className="mt-1.5 font-normal"
              options={[{ value: "yuksek", label: "Öncelikli" }, { value: "normal", label: "Normal" }, { value: "dusuk", label: "Acelesi yok" }]} />
          </div>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button type="button" onClick={onClose} className={btn.quiet}>Vazgeç</button>
          <button type="submit" disabled={busy} className={btn.primary}>{busy ? "Kaydediliyor…" : task ? "Kaydet" : "Ekle"}</button>
        </div>
      </form>
    </Modal>
  );
}
