import { useState, type ReactNode } from "react";
import { AlertDialog, Checkbox, ContextMenu as RMenu, Dialog, DropdownMenu, Popover, Select as RSelect } from "radix-ui";
import { DayPicker } from "react-day-picker";
import { tr } from "react-day-picker/locale";
import { CalendarDays, Check, ChevronDown, ChevronRight, Ellipsis, ListFilter, Pencil, X, type LucideIcon } from "lucide-react";
import { cn } from "../lib/utils";
import { btn } from "./ui";

// Tarayıcının ham açılır kutusu, işaret kutusu, takvimi ve onay penceresi yerine (Radix + DayPicker).

export const field =
  "h-10 w-full min-w-0 rounded-md border border-line bg-panel px-3 text-sm text-ink transition-colors hover:border-line2 focus:border-act focus:outline-2 focus:outline-offset-0 focus:outline-act/20 disabled:opacity-50";

export const menuBox =
  "pop z-[70] rounded-lg border border-line bg-panel shadow-[0_12px_32px_-8px_rgb(18_24_29/0.22),0_2px_6px_rgb(18_24_29/0.06)]";

export interface Option { value: string; label: string }
const EMPTY = "\u0000";

export function Select({ value, onChange, options, label, className, disabled, id }: {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  /** Görünür bir etiketi yoksa ekran okuyucu için ad. */
  label?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <RSelect.Root value={value || EMPTY} onValueChange={(v) => onChange(v === EMPTY ? "" : v)} disabled={disabled}>
      <RSelect.Trigger id={id} aria-label={label} className={cn(field, "flex items-center justify-between gap-2 text-left data-[state=open]:border-act", className)}>
        <span className="truncate"><RSelect.Value /></span>
        <RSelect.Icon asChild><ChevronDown className="size-4 shrink-0 text-dim" /></RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content position="popper" sideOffset={6} className={cn(menuBox, "max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) max-w-[calc(100vw-1.5rem)] overflow-hidden")}>
          <RSelect.Viewport className="max-h-72 p-1">
            {options.map((o) => (
              <RSelect.Item
                key={o.value}
                value={o.value || EMPTY}
                className="flex min-h-9 cursor-pointer select-none items-center justify-between gap-6 rounded-md px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-act/10 data-[state=checked]:font-semibold"
              >
                <RSelect.ItemText>{o.label}</RSelect.ItemText>
                <RSelect.ItemIndicator><Check className="size-4 text-act" /></RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

export function CheckField({ checked, onChange, children }: { checked: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink2">
      <Checkbox.Root
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        className="mt-px flex size-4.5 shrink-0 items-center justify-center rounded border border-dim/60 bg-panel text-onact transition-colors hover:border-act data-[state=checked]:border-act data-[state=checked]:bg-act"
      >
        <Checkbox.Indicator><Check className="size-3.5" strokeWidth={3} /></Checkbox.Indicator>
      </Checkbox.Root>
      <span>{children}</span>
    </label>
  );
}

const veil = "veil fixed inset-0 z-50 bg-black/45";

/** Telefonda ekranı kaplar, geniş ekranda ortada durur. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={veil} />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center sm:p-6">
          <Dialog.Content
            aria-describedby={undefined}
            className="pop pointer-events-auto flex h-full w-full flex-col bg-panel outline-none sm:h-[min(44rem,100%)] sm:max-w-md sm:rounded-xl sm:shadow-2xl"
          >
            <div className="flex items-center justify-between py-3 pl-5 pr-3">
              <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
              <Dialog.Close aria-label="Kapat" className={btn.icon}><X className="size-5" /></Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Kişi sonraki mesajında kendiliğinden döneceği için kaldırmak "takip etme" demektir. */
export const removeChat = (w: { matchedPrefix: string }) => (w.matchedPrefix === "@" ? IGNORE_PERSON : REMOVE_GROUP);
const IGNORE_PERSON = {
  title: "Bu kişi takip edilmesin mi?",
  text: "Buradaki mesajları silinir, bundan sonra yazdıkları kaydedilmez. WhatsApp'taki sohbetin olduğu gibi durur. İstersen sonra + ile geri eklersin.",
  action: "Takip etme",
};
const REMOVE_GROUP = {
  title: "Grup uygulamadan kaldırılsın mı?",
  text: "Buradaki mesajları, notları ve dosyaları silinir. WhatsApp'taki grubun olduğu gibi durur.",
  action: "Kaldır",
};
export const REMOVE_FOLDER = {
  title: "Klasör kaldırılsın mı?",
  text: "Yalnız klasör gider. Sohbetler ve mesajlar silinmez.",
  action: "Kaldır",
};

/** Onay sorar. `children` verilirse onu açan düğme odur, verilmezse hemen açılır. */
export function Confirm({ title, text, action, onConfirm, onClose, children }: {
  title: string;
  text: string;
  action: string;
  onConfirm: () => void;
  onClose?: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog.Root {...(children ? {} : { open: true })} onOpenChange={(open) => !open && onClose?.()}>
      {children && <AlertDialog.Trigger asChild>{children}</AlertDialog.Trigger>}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={veil} />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-5">
          <AlertDialog.Content className="pop pointer-events-auto w-full max-w-sm rounded-xl bg-panel p-5 shadow-2xl outline-none">
            <AlertDialog.Title className="text-base font-semibold">{title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-1.5 text-sm leading-relaxed text-ink2">{text}</AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Cancel className={btn.plain}>Vazgeç</AlertDialog.Cancel>
              <AlertDialog.Action onClick={onConfirm} className={cn(btn.primary, "bg-destructive hover:bg-destructive/85")}>{action}</AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </div>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

interface RenameProps {
  name: string;
  /** Ad yerine başka bir şey yazılıyorsa alanın adı ve örneği. */
  text?: { label: string; placeholder: string };
  note?: { value: string; label: string; placeholder: string };
  hint?: string;
  onSave: (name: string, note: string) => Promise<void>;
}

function RenameForm({ name, text, note, hint, onSave, onClose }: RenameProps & { onClose: () => void }) {
  const [draft, setDraft] = useState({ name, note: note?.value ?? "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(draft.name.trim(), draft.note.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <label className="block text-sm font-medium">{text?.label ?? "Ad"}
        <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={text ? 200 : 80} placeholder={text?.placeholder} className={cn(field, "mt-1.5 font-normal")} />
      </label>
      {note && (
        <label className="block text-sm font-medium">{note.label}
          <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} maxLength={60} placeholder={note.placeholder} className={cn(field, "mt-1.5 font-normal")} />
        </label>
      )}
      {hint && <p className="text-[0.8125rem] leading-snug text-dim">{hint}</p>}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={btn.quiet}>Vazgeç</button>
        <button type="submit" disabled={busy} className={btn.primary}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
      </div>
    </form>
  );
}

/** Adın yanındaki kalem: ad ve istenirse kısa açıklama. */
export function Rename({ label, ...form }: RenameProps & { label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={label} title={label} className={cn(btn.icon, "size-8 data-[state=open]:bg-sub data-[state=open]:text-ink")}><Pencil className="size-4" /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} align="start" collisionPadding={12} className={cn(menuBox, "w-80 max-w-[calc(100vw-1.5rem)] p-4 outline-none")}>
          <RenameForm {...form} onClose={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Aynı form, sağ tık menüsünden açılınca pencere olarak. */
export function RenameDialog({ title, onClose, ...form }: RenameProps & { title: string; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={veil} />
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center p-5">
          <Dialog.Content aria-describedby={undefined} className="pop pointer-events-auto w-full max-w-sm rounded-xl bg-panel p-5 shadow-2xl outline-none">
            <Dialog.Title className="mb-3 text-base font-semibold">{title}</Dialog.Title>
            <RenameForm {...form} onClose={onClose} />
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type MenuItem = "line" | { label: string; icon: LucideIcon; danger?: boolean } & ({ run: () => void } | { items: { label: string; icon: LucideIcon; run: () => void }[] });

export const menuItem =
  "flex min-h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-act/10 data-[state=open]:bg-act/10";

/** İki menü de aynı satırları gösterir; Radix'te parçaların adı da aynıdır. */
function MenuRows({ of, items, box }: { of: typeof RMenu | typeof DropdownMenu; items: MenuItem[]; box: string }) {
  const M = of as typeof RMenu;
  return items.map((item, i) => {
    if (item === "line") return <M.Separator key={i} className="mx-2 my-1 h-px bg-line" />;
    const Icon = item.icon;
    if ("run" in item) {
      return (
        <M.Item key={i} onSelect={item.run} className={cn(menuItem, item.danger && "text-destructive data-[highlighted]:bg-destructive/10")}>
          <Icon className={cn("size-4 shrink-0", !item.danger && "text-dim")} /> {item.label}
        </M.Item>
      );
    }
    return (
      <M.Sub key={i}>
        <M.SubTrigger className={menuItem}>
          <Icon className="size-4 shrink-0 text-dim" /> <span className="flex-1">{item.label}</span> <ChevronRight className="size-4 text-dim" />
        </M.SubTrigger>
        <M.Portal>
          <M.SubContent collisionPadding={8} sideOffset={4} className={cn(box, "max-h-80 overflow-y-auto")}>
            {item.items.map((s, j) => (
              <M.Item key={j} onSelect={s.run} className={menuItem}><s.icon className="size-4 shrink-0 text-dim" /> <span className="truncate">{s.label}</span></M.Item>
            ))}
          </M.SubContent>
        </M.Portal>
      </M.Sub>
    );
  });
}

/** Sağ tık (telefonda basılı tutma) menüsü. */
export function ContextMenu({ items, children }: { items: MenuItem[]; children: ReactNode }) {
  const box = cn(menuBox, "min-w-[min(13rem,var(--radix-context-menu-content-available-width))] max-w-[min(18rem,var(--radix-context-menu-content-available-width))] p-1");
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{children}</RMenu.Trigger>
      <RMenu.Portal>
        <RMenu.Content collisionPadding={8} className={box}><MenuRows of={RMenu} items={items} box={box} /></RMenu.Content>
      </RMenu.Portal>
    </RMenu.Root>
  );
}

/** Sağ tıklamayı bilmeyen de bulsun: aynı menüyü açan görünür düğme. */
export function MenuButton({ items, label, className }: { items: MenuItem[]; label: string; className?: string }) {
  const box = cn(menuBox, "min-w-52 max-w-72 p-1");
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={label} title={label} className={cn(btn.icon, "size-8 data-[state=open]:bg-sub data-[state=open]:opacity-100", className)}><Ellipsis className="size-4.5" /></DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={box}><MenuRows of={DropdownMenu} items={items} box={box} /></DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export interface FilterGroup { key: string; label: string; icon: LucideIcon; options: Option[] }

/** "Filtrele" düğmesi: her satır bir seçenek listesi açar, seçili olanın yanında nokta durur. */
export function FilterMenu({ groups, value, onChange }: {
  groups: FilterGroup[];
  value: Record<string, string | undefined>;
  onChange: (value: Record<string, string | undefined>) => void;
}) {
  const active = groups.filter((g) => value[g.key]);
  // Dar ekranda yanda yer yok; alt liste menünün üstüne açılır.
  const beside = innerWidth >= 640 ? 4 : -200;
  const dot = <span className="size-2 shrink-0 rounded-full bg-act" />;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={cn(btn.plain, "h-10 shrink-0 data-[state=open]:border-act")}>
        <ListFilter className="size-4" /> Filtrele {active.length > 0 && <>{dot}<span className="sr-only">{active.length} filtre açık</span></>}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={8} className={cn(menuBox, "w-60 p-1")}>
          {groups.map((g) => (
            <DropdownMenu.Sub key={g.key}>
              <DropdownMenu.SubTrigger className={menuItem}>
                <g.icon className="size-4 shrink-0 text-dim" />
                <span className="min-w-0 flex-1 truncate">{g.label}</span>
                {value[g.key] && dot}
                <ChevronRight className="size-4 shrink-0 text-dim" />
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent collisionPadding={8} sideOffset={beside} className={cn(menuBox, "max-h-80 min-w-48 max-w-64 overflow-y-auto p-1")}>
                  <DropdownMenu.RadioGroup value={value[g.key] ?? ""} onValueChange={(v) => onChange({ ...value, [g.key]: v || undefined })}>
                    {[{ value: "", label: "Hepsi" }, ...g.options].map((o) => (
                      <DropdownMenu.RadioItem key={o.value} value={o.value} className={cn(menuItem, "justify-between gap-6 data-[state=checked]:font-semibold")}>
                        <span className="truncate">{o.label}</span>
                        <DropdownMenu.ItemIndicator><Check className="size-4 text-act" /></DropdownMenu.ItemIndicator>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          ))}
          {active.length > 0 && (
            <>
              <DropdownMenu.Separator className="mx-2 my-1 h-px bg-line" />
              <DropdownMenu.Item onSelect={() => onChange({})} className={menuItem}><X className="size-4 shrink-0 text-dim" /> Filtreyi kaldır</DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const two = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => ({ value: two(i), label: two(i) }));

/** Değer, datetime-local ile aynı biçimde: "2026-12-22T14:30". */
export function DateTime({ value, onChange, label, className }: { value: string; onChange: (value: string) => void; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const date = new Date(value);
  const [day, time = "09:00"] = value.split("T");
  const [hour, minute] = time.split(":") as [string, string];
  const minutes = [...new Set(["00", "15", "30", "45", minute])].sort().map((m) => ({ value: m, label: m }));
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger aria-label={label} className={cn(field, "flex items-center gap-2 text-left data-[state=open]:border-act", className)}>
        <CalendarDays className="size-4 shrink-0 text-dim" />
        <span className="truncate">{date.toLocaleString("tr-TR", { day: "numeric", month: "short", weekday: "short", hour: "2-digit", minute: "2-digit" })}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content sideOffset={6} align="start" collisionPadding={12} className={cn(menuBox, "p-3 outline-none")}>
          <DayPicker
            mode="single"
            required
            locale={tr}
            selected={date}
            defaultMonth={date}
            onSelect={(d) => onChange(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${time}`)}
            classNames={{
              months: "relative",
              nav: "absolute inset-x-0 top-0 flex justify-between",
              button_previous: btn.icon,
              button_next: btn.icon,
              chevron: "size-4 fill-current",
              month_caption: "flex h-9 items-center justify-center text-sm font-semibold capitalize",
              month_grid: "mt-1 border-collapse",
              weekday: "size-9 text-xs font-medium text-dim",
              day: "p-0 text-center text-sm",
              day_button: "size-9 rounded-full hover:bg-sub",
              today: "font-semibold text-act",
              outside: "text-dim/50",
              selected: "font-semibold [&>button]:bg-act [&>button]:text-onact [&>button]:hover:bg-act2",
            }}
          />
          <div className="mt-2 flex items-center gap-2 border-t border-line pt-3">
            <span className="flex-1 text-sm text-dim">Saat</span>
            <Select label="Saat" value={hour} options={HOURS} onChange={(h) => onChange(`${day}T${h}:${minute}`)} className="w-18" />
            <span aria-hidden>:</span>
            <Select label="Dakika" value={minute} options={minutes} onChange={(m) => onChange(`${day}T${hour}:${m}`)} className="w-18" />
          </div>
          <button type="button" onClick={() => setOpen(false)} className={cn(btn.primary, "mt-3 w-full")}>Tamam</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
