import { useRef, useState } from "react";
import { AlertCircle, ArrowDown, ArrowUp, Folder, GripVertical, MessagesSquare, Star } from "lucide-react";
import type { Rank } from "../../shared/company";
import { Modal } from "./controls";
import { btn } from "./ui";

const ICON = { news: AlertCircle, star: Star, folder: Folder, rest: MessagesSquare };
const HINT = { news: "Vefat, hastane, acil, iptal gibi", star: "", folder: "Klasör", rest: "Yıldızı ve klasörü olmayanlar" };

/** Cevap bekleyenlerin sırası: tutup sürükle ya da oklarla taşı. */
export function OrderDialog({ order, onClose, onSave }: { order: Rank[]; onClose: () => void; onSave: (keys: string[]) => Promise<void> }) {
  const [items, setItems] = useState(order);
  const [held, setHeld] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLOListElement>(null);

  const move = (key: string, to: number) => setItems((old) => {
    const from = old.findIndex((r) => r.key === key);
    if (from < 0 || to < 0 || to >= old.length || to === from) return old;
    const next = [...old];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  });

  function grab(e: React.PointerEvent, key: string) {
    if (e.button !== 0) return;
    e.preventDefault();
    setHeld(key);
    // Satır yer değiştirince işaretçi yakalaması düşer; bu yüzden pencere dinlenir.
    const follow = (ev: PointerEvent) => {
      const rows = [...(list.current?.children ?? [])];
      const to = rows.findIndex((row) => { const r = row.getBoundingClientRect(); return ev.clientY >= r.top && ev.clientY < r.bottom; });
      if (to >= 0) move(key, to);
    };
    const drop = () => {
      setHeld("");
      removeEventListener("pointermove", follow);
      removeEventListener("pointerup", drop);
      removeEventListener("pointercancel", drop);
    };
    addEventListener("pointermove", follow);
    addEventListener("pointerup", drop);
    addEventListener("pointercancel", drop);
  }

  async function save() {
    setBusy(true);
    try {
      await onSave(items.map((r) => r.key));
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Önce kim görünsün?" onClose={onClose}>
      <p className="px-5 pb-3 text-sm leading-relaxed text-ink2">Yukarıdaki önce görünür. Birini tek başına sıraya koymak için sohbetine sağ tıkla (telefonda basılı tut), "Öne al" de.</p>
      <ol ref={list} className="min-h-0 flex-1 overflow-y-auto border-y border-line px-2 py-1">
        {items.map((r, i) => {
          const Icon = ICON[r.kind];
          return (
            <li key={r.key} className={`flex items-center gap-2 rounded-md py-1 pr-1 ${held === r.key ? "bg-act/10" : ""}`}>
              {/* Sürükleme yalnız noktalardan: satırın kalanı telefonda listeyi kaydırır. */}
              <span onPointerDown={(e) => grab(e, r.key)} aria-hidden title="Sürükle" className="flex size-10 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
                <GripVertical className="size-4 text-dim" />
              </span>
              <span className="flex min-w-0 flex-1 select-none items-center gap-3 py-2">
                <Icon className={`size-4.5 shrink-0 ${r.kind === "star" ? "fill-current text-wait" : "text-dim"}`} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{r.name}</span>
                  {HINT[r.kind] && <span className="block truncate text-[0.8125rem] text-dim">{HINT[r.kind]}</span>}
                </span>
              </span>
              <button disabled={i === 0} onClick={() => move(r.key, i - 1)} aria-label={`${r.name}: yukarı`} className={`${btn.icon} disabled:opacity-30`}><ArrowUp className="size-4" /></button>
              <button disabled={i === items.length - 1} onClick={() => move(r.key, i + 1)} aria-label={`${r.name}: aşağı`} className={`${btn.icon} disabled:opacity-30`}><ArrowDown className="size-4" /></button>
            </li>
          );
        })}
      </ol>
      <div className="flex items-center justify-end gap-2 p-4">
        {error && <p role="alert" className="mr-auto text-sm text-bad">{error}</p>}
        <button onClick={onClose} className={btn.quiet}>Vazgeç</button>
        <button onClick={() => void save()} disabled={busy} className={btn.primary}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
      </div>
    </Modal>
  );
}
