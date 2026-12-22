import { useEffect, useState } from "react";
import { Check, Search, X } from "lucide-react";
import type { WhatsAppChat, WorkspaceSummary } from "../../shared/types";
import type { ChatKind, CompanyDetail } from "../../shared/company";
import { api } from "../api";
import { field, Modal } from "./controls";
import { Avatar, btn, listTime } from "./ui";

interface Props {
  workspaces: WorkspaceSummary[];
  /** Düzenlenen klasör. */
  company?: CompanyDetail;
  onClose: () => void;
  /** Verilirse klasör açılmaz, seçilenler tek tek sohbet olarak eklenir. */
  onAdded?: (workspaceIds: string[]) => void;
  onSaved?: (company: CompanyDetail) => void;
}

/** `fresh`: henüz uygulamada olmayan, kaydedince eklenecek WhatsApp sohbeti. */
type Row = { id: string; name: string; kind: ChatKind; color: string; lastAt: string | null; members?: number; fresh: boolean };

const SHOWN = 150;
const COLORS = ["#2F6846", "#2C4A6E", "#9A5B25", "#7C3E58", "#4A5D23", "#6B4E3D", "#2E5E63"];
const colorOf = (s: string) => COLORS[[...s].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 0) % COLORS.length]!;
const short = (s: string, max: number) => (s.length <= max ? s : `${[...s].slice(0, Math.floor(max / 2)).join("")}…`);
/** Ad sorulmaz: WhatsApp'taki adla eklenir, isteyen sonra kalemle değiştirir. */
const folderName = (names: string[]) =>
  names.length === 1
    ? short(names[0]!, 80)
    : names.slice(0, 2).map((n) => short(n, 30)).join(", ") + (names.length > 2 ? ` ve ${names.length - 2} sohbet daha` : "");
const fold = (text: string) => text.toLocaleLowerCase("tr");
const byTime = (a: Row, b: Row) => (b.lastAt ?? "").localeCompare(a.lastAt ?? "") || a.name.localeCompare(b.name, "tr");

export function CompanyForm({ workspaces, company, onClose, onAdded, onSaved }: Props) {
  // Seçilen sohbet → açıklaması. Burada yalnız seçilir; ad ve açıklama sonradan kalemle değişir.
  const [picks, setPicks] = useState<Record<string, string>>(() =>
    Object.fromEntries((company?.chats ?? []).map((c) => [c.workspaceId, c.role])),
  );
  const [first] = useState(() => new Set(Object.keys(picks)));
  const [chats, setChats] = useState<WhatsAppChat[] | null>(null);
  const [offline, setOffline] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Adlar yalnız bu pencerede görünür; seçilmeyenler hiçbir yere yazılmaz.
  useEffect(() => {
    let live = true;
    api.whatsappChats()
      .then((r) => live && setChats(r.chats))
      .catch((e: Error) => { if (live) { setChats([]); setOffline(e.message); } });
    return () => { live = false; };
  }, []);

  const known = new Set(workspaces.map((w) => w.whatsappJid));
  const rows: Row[] = [
    ...(onAdded ? [] : workspaces).map((w) => ({
      id: w.id,
      name: w.clientName,
      kind: company?.chats.find((c) => c.workspaceId === w.id)?.kind ?? ((w.whatsappJid?.endsWith("@g.us") ? "group" : "person") as ChatKind),
      color: w.avatarColor,
      lastAt: w.lastMessageAt,
      fresh: false,
    })),
    ...(chats ?? []).filter((c) => !known.has(c.jid)).map((c) => ({
      id: c.jid, name: c.name, kind: c.kind, color: colorOf(c.jid), lastAt: c.lastAt, members: c.members, fresh: true,
    })),
  ].sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || byTime(a, b));

  const q = fold(search.trim());
  const found = rows.filter((r) => fold(r.name).includes(q));
  const picked = Object.keys(picks).map((id) => rows.find((r) => r.id === id)).filter((r) => r !== undefined);

  function toggle(id: string) {
    setPicks(({ [id]: old, ...rest }) => (old === undefined ? { ...rest, [id]: "" } : rest));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const selected = [];
      for (const r of picked)
        selected.push({ workspaceId: r.fresh ? (await api.followChat(r.id)).workspaceId : r.id, role: picks[r.id]!, kind: r.kind });
      if (onAdded) return onAdded(selected.map((s) => s.workspaceId));
      onSaved?.((await api.saveCompany({ name: company?.name ?? folderName(picked.map((p) => p.name)), chats: selected }, company?.id)).company);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setBusy(false);
    }
  }

  return (
    <Modal title={onAdded ? "Kişi veya grup ekle" : company ? "Kişi ekle veya çıkar" : "Yeni klasör"} onClose={onClose}>
      <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
        <div className="space-y-3 px-5 pb-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-dim" />
            <input
              aria-label="Kişi veya grup ara"
              autoFocus={matchMedia("(pointer: fine)").matches}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              placeholder="Kişi veya grup ara"
              className={`${field} pl-9`}
            />
          </label>
          {picked.length > 0 && (
            <ul aria-label="Seçilenler" className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
              {picked.map((r) => (
                <li key={r.id} className="flex max-w-full items-center gap-1 rounded-full bg-act/10 py-0.5 pl-3 pr-0.5 text-sm font-medium text-act2">
                  <span className="truncate">{r.name}</span>
                  <button type="button" onClick={() => toggle(r.id)} aria-label={`${r.name} seçimini kaldır`} className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-act/15">
                    <X className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <ul aria-label="Kişiler ve gruplar" className="min-h-0 flex-1 overflow-y-auto border-t border-line px-2 py-2">
          {found.slice(0, SHOWN).map((r) => {
            const on = picks[r.id] !== undefined;
            const hint = [r.kind === "group" ? "Grup" : "", r.members ? `${r.members} kişi` : "", r.lastAt ? listTime(r.lastAt) : ""].filter(Boolean).join(" · ");
            return (
              <li key={r.id}>
                <button type="button" role="checkbox" aria-checked={on} aria-label={r.name} onClick={() => toggle(r.id)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left focus-visible:-outline-offset-2 ${on ? "bg-act/5" : "hover:bg-sub"}`}>
                  <Avatar name={r.name} color={r.color} group={r.kind === "group"} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9375rem] font-medium">{r.name}</span>
                    {hint && <span className="block truncate text-[0.8125rem] text-dim">{hint}</span>}
                  </span>
                  <span aria-hidden className={`flex size-5.5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${on ? "border-act bg-act text-onact" : "border-line2"}`}>
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                </button>
              </li>
            );
          })}
          {chats === null && (
            <li role="status" className="px-3 py-3 text-sm text-dim">WhatsApp sohbetlerin getiriliyor…</li>
          )}
          {offline && <li role="alert" className="px-3 py-3 text-sm text-wait">WhatsApp sohbetleri alınamadı: {offline}</li>}
          {chats !== null && found.length === 0 && !offline && <li className="px-3 py-3 text-sm text-dim">Bu adla sohbet yok.</li>}
          {found.length > SHOWN && <li className="px-3 py-3 text-sm text-dim">{found.length - SHOWN} sohbet daha var, adını yazıp ara.</li>}
        </ul>

        <div className="border-t border-line px-5 py-3">
          {error && <p role="alert" className="mb-2 text-sm text-bad">{error}</p>}
          <div className="flex items-center justify-between gap-3">
            <p className="text-[0.8125rem] leading-snug text-dim">Kişiler yazınca kendiliğinden gelir, grupları sen eklersin.</p>
            <button type="submit" disabled={busy || !picked.length} className={`${btn.primary} min-h-10 px-4`}>
              {busy ? "Kaydediliyor…" : picked.length ? onAdded ? (picked.length > 1 ? `${picked.length} sohbeti ekle` : "Ekle") : `${picked.length} sohbetle kaydet` : "Sohbet seç"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
