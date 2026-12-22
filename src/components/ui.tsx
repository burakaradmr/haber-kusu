import { Users } from "lucide-react";
import type { Source } from "../../shared/company";

export const btn = {
  primary:
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-act px-3 py-1.5 text-sm font-medium text-onact hover:bg-act2 disabled:opacity-50",
  plain:
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-sm font-medium text-ink hover:bg-sub disabled:opacity-50",
  quiet:
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-dim hover:bg-sub hover:text-ink disabled:opacity-50",
  icon: "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-dim hover:bg-sub hover:text-ink disabled:opacity-50",
};

/** "ABC - …" gibi ön ek kuralıyla gelen grup yeni mesajda kendiliğinden döner; öbürleri kaldırılabilir. */
export const removable = (w: { matchedPrefix: string }) => /^[@=]/.test(w.matchedPrefix);

export function Avatar({ name, color, group = false, small = false }: { name: string; color: string; group?: boolean; small?: boolean }) {
  const letters = name.split(/\s+/).filter((w) => /^[\p{L}\d]/u.test(w)).slice(0, 2).map((w) => w[0]).join("");
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${small ? "size-7 text-[0.6875rem]" : "size-10 text-sm"}`}
      style={{ backgroundColor: color }}
    >
      {group ? <Users className={small ? "size-3.5" : "size-4.5"} /> : letters.toLocaleUpperCase("tr") || "?"}
    </span>
  );
}

export function Who({ s }: { s: Source }) {
  const detail = [s.role, s.group && `${s.group} grubunda`].filter(Boolean).join(", ");
  return (
    <span className="font-semibold">
      {s.who}
      {detail && <span className="font-normal text-dim"> · {detail}</span>}
    </span>
  );
}

export function waited(iso: string): string {
  const hours = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  if (hours < 1) return "az önce";
  return hours < 24 ? `${hours} saattir` : `${Math.floor(hours / 24)} gündür`;
}

export const when = (iso: string) =>
  new Date(iso).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Listede WhatsApp'taki gibi: bugünse saat, değilse gün. */
export function listTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "Dün";
  if (days < 7) return d.toLocaleDateString("tr-TR", { weekday: "long" });
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}
