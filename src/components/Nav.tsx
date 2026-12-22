import { useState } from "react";
import { Images, ListTodo, MessageCircleReply, MessagesSquare, Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun, type LucideIcon } from "lucide-react";
import { cn } from "../lib/utils";
import { useDark } from "../theme";

export type Page = "waiting" | "chats" | "tasks" | "media" | "settings";

/** Geniş ekranda en soldaki menü. Telefonda aynı girişler sohbet listesinin üstünde durur. */
export function Nav({ page, waiting, unread, tasks, connected, onPage }: {
  page: Page;
  waiting: number;
  unread: number;
  tasks: number;
  connected: boolean;
  onPage: (page: Page) => void;
}) {
  const [open, setOpen] = useState(() => {
    try { const saved = localStorage.getItem("menu"); if (saved) return saved === "acik"; } catch { /* saklanamıyorsa varsayılan */ }
    return innerWidth >= 1280;
  });
  const [dark, toggleDark] = useDark();
  // 1024'ün altında yer yok, menü hep dar durur.
  const label = open ? "hidden min-w-0 flex-1 truncate lg:block" : "sr-only";
  const line = (on: boolean) => cn(
    "relative flex h-9 w-full items-center justify-center gap-3 rounded-md px-2.5 text-left text-sm font-medium",
    open && "lg:justify-start",
    on ? "bg-act/10 text-act" : "text-ink2 hover:bg-sub hover:text-ink",
  );

  const item = (key: Page, text: string, Icon: LucideIcon, count = 0, hot = false) => (
    <button key={key} type="button" onClick={() => onPage(key)} aria-current={page === key ? "page" : undefined} title={text} className={line(page === key)}>
      <Icon className="size-4.5 shrink-0" />
      <span className={label}>{text}</span>
      {count > 0 && (
        <>
          <span className={cn("text-[0.8125rem] font-semibold tabular-nums", hot ? "text-wait" : "text-dim", open ? "hidden lg:block" : "sr-only")}>{count}</span>
          <span aria-hidden className={cn("absolute right-1.5 top-1.5 size-2 rounded-full", hot ? "bg-wait" : "bg-act", open && "lg:hidden")} />
        </>
      )}
    </button>
  );
  const rule = <div className="mx-1 my-1.5 h-px bg-line" />;
  const Toggle = open ? PanelLeftClose : PanelLeftOpen;

  return (
    <nav aria-label="Menü" className={cn("hidden h-full w-14 shrink-0 flex-col overflow-y-auto bg-panel p-2 md:flex", open && "lg:w-54")}>
      <div className={cn("mb-2 flex h-11 shrink-0 items-center justify-center gap-2.5", open && "lg:justify-start lg:px-1.5")}>
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="size-8 shrink-0" />
        <span className={cn("text-[0.9375rem] font-semibold", open ? "hidden lg:block" : "hidden")}>Haber Kuşu</span>
      </div>
      {item("waiting", "Cevap bekleyenler", MessageCircleReply, waiting, true)}
      {rule}
      {item("chats", "Sohbetler", MessagesSquare, unread)}
      {item("tasks", "Yapılacaklar", ListTodo, tasks)}
      {rule}
      {item("media", "Fotoğraf ve dosyalar", Images)}
      {rule}
      {item("settings", "Ayarlar", Settings)}
      <div className="mt-auto pt-4">
        <button type="button" onClick={() => onPage("settings")} title={connected ? "WhatsApp bağlı" : "WhatsApp bağlı değil"} className={line(false)}>
          <span className="flex size-4.5 shrink-0 items-center justify-center"><span className={`size-2.5 rounded-full ${connected ? "bg-act" : "bg-wait"}`} /></span>
          <span className={label}>{connected ? "WhatsApp bağlı" : "WhatsApp bağlı değil"}</span>
        </button>
        <button type="button" onClick={toggleDark} title={dark ? "Açık görünüm" : "Koyu görünüm"} className={line(false)}>
          {dark ? <Sun className="size-4.5 shrink-0" /> : <Moon className="size-4.5 shrink-0" />}
          <span className={label}>{dark ? "Açık görünüm" : "Koyu görünüm"}</span>
        </button>
        <button type="button" aria-expanded={open} title={open ? "Menüyü daralt" : "Menüyü genişlet"} className={cn(line(false), "hidden lg:flex")}
          onClick={() => { setOpen(!open); try { localStorage.setItem("menu", open ? "dar" : "acik"); } catch { /* bu oturumda geçerli */ } }}>
          <Toggle className="size-4.5 shrink-0" />
          <span className={label}>{open ? "Daralt" : "Genişlet"}</span>
        </button>
      </div>
    </nav>
  );
}
