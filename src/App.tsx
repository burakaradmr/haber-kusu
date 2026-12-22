import { useCallback, useEffect, useState } from "react";
import type { WhatsAppBridgeStatus, WorkspaceSummary } from "../shared/types";
import type { CompanyDetail, CompanySummary, Rank, Waiting } from "../shared/company";
import { ArrowUpDown, CheckCheck, EyeOff, Folder, FolderInput, FolderMinus, FolderPlus, Images, ListTodo, Pencil, Star, StarOff, StickyNote, Trash2, UserPlus } from "lucide-react";
import { api } from "./api";
import { CompanyForm } from "./components/CompanyForm";
import { GetStarted } from "./components/Connection";
import { TaskDialog } from "./components/Tasks";
import { TasksView, type TaskFilter } from "./components/TasksView";
import { Nav, type Page } from "./components/Nav";
import { MediaView, type MediaFilter } from "./components/MediaView";
import { OrderDialog } from "./components/OrderDialog";
import { CompanyView } from "./components/CompanyView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { WaitingView } from "./components/WaitingView";
import { WorkspaceView } from "./components/WorkspaceView";
import { Confirm, RenameDialog, removeChat, REMOVE_FOLDER, type MenuItem } from "./components/controls";
import { btn, removable } from "./components/ui";
import { clearNotice } from "./push";

/** "home" telefonda listeyi, geniş ekranda cevap bekleyenleri gösterir; "chats" ikisinde de sohbet listesidir. */
type Route =
  | { view: "home" | "chats" | "waiting" | "settings" }
  | { view: "workspace"; id: string; company?: string; message?: string }
  | { view: "tasks"; open?: string; filter?: TaskFilter }
  | { view: "media"; from?: string; docs?: boolean; filter?: MediaFilter }
  | { view: "company"; id: string };

/** Sağ tık menüsünden açılan pencere. */
type Asked =
  | { what: "renameChat" | "removeChat" | "task"; chat: WorkspaceSummary }
  | { what: "note"; chat: WorkspaceSummary; note: string }
  | { what: "renameFolder" | "people" | "removeFolder"; folder: CompanyDetail };

/** Bildirimden gelen adres: sohbet ya da ayarlar. */
function fromLink(search: string): Route {
  const link = new URLSearchParams(search);
  const id = link.get("workspace");
  if (id && /^ws_[a-z0-9_]+$/i.test(id)) return { view: "workspace", id };
  return { view: link.get("view") === "settings" ? "settings" : "home" };
}

export default function App() {
  const [route, setRoute] = useState<Route>(() => fromLink(location.search));
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [folders, setFolders] = useState<CompanySummary[]>([]);
  const [wa, setWa] = useState<WhatsAppBridgeStatus | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [note, setNote] = useState("");
  // Menüden yapılan değişiklikte açık ekran da yeniden yüklensin.
  const [stamp, setStamp] = useState(0);
  const [queue, setQueue] = useState<Waiting[]>([]);
  const [order, setOrder] = useState<Rank[]>([]);
  const [ordering, setOrdering] = useState(false);
  const [adding, setAdding] = useState<"chat" | "folder" | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);

  // Telefonun geri tuşu uygulamadan çıkmak yerine bir önceki ekrana dönsün.
  const go = useCallback((next: Route) => {
    history.pushState(next, "");
    setRoute(next);
  }, []);
  useEffect(() => {
    history.replaceState(route, "");
    const back = (e: PopStateEvent) => setRoute((e.state as Route | null) ?? { view: "home" });
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  // Uygulama açıkken bildirime dokunulursa sayfa yenilenmeden o sohbete geçilir.
  useEffect(() => {
    const opened = (e: MessageEvent) => { if (typeof e.data?.open === "string") go(fromLink(e.data.open)); };
    navigator.serviceWorker?.addEventListener("message", opened);
    return () => navigator.serviceWorker?.removeEventListener("message", opened);
  }, [go]);
  useEffect(() => { if (route.view === "workspace") void clearNotice(route.id); }, [route]);

  const refresh = useCallback(async () => {
    try {
      const [list, companies, wa] = await Promise.all([
        api.listWorkspaces(),
        api.companies(),
        api.getWhatsAppStatus().catch(() => null),
      ]);
      setWorkspaces(list.workspaces);
      setFolders(companies.companies);
      setQueue(companies.queue);
      setOrder(companies.order);
      if (wa) setWa(wa.whatsapp);
      setLoaded(true);
      setLoadError("");
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Sunucuya ulaşılamadı.");
    }
  }, []);
  useEffect(() => {
    void refresh();
    const look = () => { if (!document.hidden) void refresh(); };
    const timer = setInterval(look, 10_000);
    // Telefonda uygulamaya dönünce on saniye beklenmesin.
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [refresh]);

  const home = () => go({ view: "chats" });
  /** Değiştirir, listeyi tazeler; olmazsa üstte söyler. */
  const act = (job: () => Promise<unknown>) => void job().then(refresh, (e: Error) => setNote(e.message));
  const folderOf = (id: string) => folders.find((f) => f.chats.some((c) => c.workspaceId === id));
  const showing = (id: string) => (route.view === "workspace" || route.view === "company") && route.id === id;
  // Başka bir sohbette yazılmakta olan mesaj silinmesin: yalnız değişen ekran yeniden yüklenir.
  const reload = (...ids: (string | undefined)[]) => { if (ids.some((id) => id && showing(id))) setStamp((n) => n + 1); };
  const askFolder = (what: "renameFolder" | "people" | "removeFolder", id: string) =>
    act(async () => setAsked({ what, folder: (await api.company(id)).company }));

  function chatMenu(w: WorkspaceSummary): MenuItem[] {
    const inside = folderOf(w.id);
    const move = (folder: string | null) => act(async () => {
      const r = await api.moveChat(w.id, folder);
      if (r.folder) go({ view: "company", id: r.folder });
      else if (inside && showing(inside.id)) home();
    });
    return [
      ...(w.unreadCount > 0 ? [{ label: "Okundu say", icon: CheckCheck, run: () => act(async () => {
        const last = (await api.getWorkspace(w.id)).workspace.lastInboundId;
        if (last) await api.markRead(w.id, last);
      }) }] : []),
      { label: "Yapılacak ekle", icon: ListTodo, run: () => setAsked({ what: "task", chat: w }) },
      { label: w.important ? "Yıldızı kaldır" : "Öne al", icon: w.important ? StarOff : Star,
        run: () => act(async () => { await api.star(w.id, !w.important); reload(w.id); }) },
      ...(w.important ? [{ label: "Sırasını değiştir", icon: ArrowUpDown, run: () => setOrdering(true) }] : []),
      { label: "Fotoğraf ve dosyaları", icon: Images, run: () => go({ view: "media", from: w.id }) },
      { label: "Not yaz", icon: StickyNote, run: () => act(async () =>
        setAsked({ what: "note", chat: w, note: (await api.getWorkspace(w.id)).workspace.profile?.manualNotes ?? "" })) },
      { label: "Adını değiştir", icon: Pencil, run: () => setAsked({ what: "renameChat", chat: w }) },
      { label: inside ? "Başka klasöre taşı" : "Klasöre koy", icon: FolderInput, items: [
        ...folders.filter((f) => f !== inside).map((f) => ({ label: f.name, icon: Folder, run: () => move(f.id) })),
        { label: "Yeni klasör", icon: FolderPlus, run: () => move("new") },
      ] },
      ...(inside ? [{ label: "Klasörden çıkar", icon: FolderMinus, run: () => move(null) }] : []),
      ...(removable(w) ? ["line" as const, { label: w.matchedPrefix === "@" ? "Takip etme" : "Grubu kaldır", icon: w.matchedPrefix === "@" ? EyeOff : Trash2, danger: true, run: () => setAsked({ what: "removeChat", chat: w }) }] : []),
    ];
  }
  const folderMenu = (f: CompanySummary): MenuItem[] => [
    { label: "Sırasını değiştir", icon: ArrowUpDown, run: () => setOrdering(true) },
    { label: "Adını değiştir", icon: Pencil, run: () => askFolder("renameFolder", f.id) },
    { label: "Fotoğraf ve dosyaları", icon: Images, run: () => go({ view: "media", from: "", filter: { folder: f.id } }) },
    { label: "Kişi ekle veya çıkar", icon: UserPlus, run: () => askFolder("people", f.id) },
    "line",
    { label: "Klasörü kaldır", icon: Trash2, danger: true, run: () => askFolder("removeFolder", f.id) },
  ];
  // Telefon hiç bağlanmadıysa hangi sayfaya basılırsa basılsın önce bağlama adımları görünür.
  const start = loaded && !!wa && !wa.hasSavedSession && wa.status !== "connected" && workspaces.length === 0 && route.view !== "settings";
  const offline = !start && !!wa && !["connected", "connecting"].includes(wa.status) && route.view !== "settings";
  const atHome = route.view === "home";
  const listing = atHome || route.view === "chats";
  // Öbür sayfaların kendi listesi var.
  const withList = !["tasks", "media", "settings"].includes(route.view);
  const page: Page = atHome ? "waiting" : ["workspace", "company"].includes(route.view) ? "chats" : (route.view as Page);
  const waitingIds = new Set(queue.map((w) => w.workspaceId));
  return (
    <div className="flex h-dvh text-ink md:gap-px md:bg-line">
      <Nav page={page} waiting={queue.length} unread={workspaces.reduce((n, w) => n + w.unreadCount, 0)} tasks={workspaces.reduce((n, w) => n + w.openTodoCount, 0)}
        connected={wa?.status === "connected"} onPage={(view) => go({ view })} />
      <div className={`${listing && !start ? "block" : "hidden"} w-full shrink-0 md:w-80 ${withList && !start ? "md:block" : "md:hidden"}`}>
        <Sidebar
          workspaces={workspaces}
          folders={folders}
          order={order}
          waitingIds={waitingIds}
          loaded={loaded}
          waStatus={wa?.status ?? "disconnected"}
          active={route}
          onWaiting={() => go({ view: "waiting" })}
          onTasks={() => go({ view: "tasks" })}
          onMedia={() => go({ view: "media" })}
          onFolder={(id) => go({ view: "company", id })}
          onChat={(id) => go({ view: "workspace", id })}
          onSettings={() => go({ view: "settings" })}
          onAddChat={() => setAdding("chat")}
          onAddFolder={() => setAdding("folder")}
          chatMenu={chatMenu}
          folderMenu={folderMenu}
        />
      </div>
      <main className={`${listing && !start ? "hidden" : "flex"} min-w-0 flex-1 flex-col md:flex`}>
        {loadError && (
          <div role="alert" className="flex items-center justify-between gap-3 bg-badbg px-4 py-2 text-sm text-bad">
            <span>Sunucuya bağlanılamadı: {loadError}</span>
            <button type="button" onClick={() => void refresh()} className={btn.plain}>Tekrar dene</button>
          </div>
        )}
        {note && (
          <div role="alert" className="flex items-center justify-between gap-3 bg-badbg px-4 py-2 text-sm text-bad">
            <span>{note}</span>
            <button type="button" onClick={() => setNote("")} className={btn.quiet}>Kapat</button>
          </div>
        )}
        {offline && (
          <div role="status" className="flex items-center justify-between gap-3 bg-waitbg px-4 py-2 text-sm text-wait2">
            <span>WhatsApp bağlı değil, yeni mesaj gelmiyor.</span>
            <button type="button" onClick={() => go({ view: "settings" })} className={btn.plain}>Bağla</button>
          </div>
        )}
        <div className="min-h-0 flex-1">
          {start ? <GetStarted onConnected={refresh} /> : <>
          {(atHome || route.view === "waiting") && (
            <WaitingView
              queue={queue}
              order={order}
              onOrder={() => setOrdering(true)}
              hasChats={workspaces.length > 0}
              loaded={loaded}
              onBack={home}
              onAdd={() => setAdding("chat")}
              onFolder={(id) => go({ view: "company", id })}
              onChat={(id, company) => go({ view: "workspace", id, company })}
              onChanged={refresh}
            />
          )}
          {route.view === "chats" && (
            <div className="flex h-full items-center justify-center bg-panel p-8 text-center text-dim">{workspaces.length ? "Soldan bir sohbet seç." : ""}</div>
          )}
          {route.view === "tasks" && (
            <TasksView
              workspaces={workspaces}
              folders={folders}
              order={order}
              open={route.open}
              filter={route.filter ?? {}}
              onFilter={(filter) => { const next: Route = { ...route, filter }; history.replaceState(next, ""); setRoute(next); }}
              onOpen={(open) => go({ ...route, open })}
              onBack={home}
              onFolder={(id) => go({ view: "company", id })}
              onChanged={refresh}
            />
          )}
          {route.view === "media" && (
            <MediaView
              workspaces={workspaces}
              folders={folders}
              order={order}
              from={route.from}
              docs={route.docs ?? false}
              filter={route.filter ?? {}}
              // Süzgeç geçmişte kalır: mesajdan geri dönünce aynı yerden devam edilir.
              onView={(change) => { const next: Route = { ...route, ...change }; history.replaceState(next, ""); setRoute(next); }}
              onPick={(from) => go({ ...route, from })}
              onBack={home}
              onMessage={(id, message) => go({ view: "workspace", id, message })}
            />
          )}
          {route.view === "company" && (
            <CompanyView
              key={`${route.id}${stamp}`}
              companyId={route.id}
              workspaces={workspaces}
              onBack={home}
              onChanged={refresh}
              onOpenChat={(id) => go({ view: "workspace", id, company: route.id })}
            />
          )}
          {route.view === "workspace" && (
            <WorkspaceView
              key={`${route.id}${stamp}`}
              workspaceId={route.id}
              folder={folderOf(route.id)}
              message={route.message}
              onBack={() => route.message ? history.back() : go(route.company ? { view: "company", id: route.company } : { view: "chats" })}
              onFolder={(id) => go({ view: "company", id })}
              onChanged={refresh}
              onRemoved={home}
            />
          )}
          {route.view === "settings" && (
            <SettingsView onBack={home} onSaved={refresh} onOpenChat={(id) => go({ view: "workspace", id })} />
          )}
          </>}
        </div>
      </main>
      {ordering && <OrderDialog order={order} onClose={() => setOrdering(false)} onSave={async (keys) => { await api.saveOrder(keys); await refresh(); }} />}
      {asked?.what === "renameChat" && (
        <RenameDialog title="Sohbetin adı" name={asked.chat.clientName} hint={`Yalnız bu uygulamada değişir. WhatsApp'taki adı: ${asked.chat.whatsappGroupName}`}
          onClose={() => setAsked(null)}
          onSave={async (name) => { await api.label(asked.chat.id, name); await refresh(); reload(asked.chat.id, folderOf(asked.chat.id)?.id); }} />
      )}
      {asked?.what === "task" && (
        <TaskDialog chat={asked.chat.id} chatName={asked.chat.clientName} onClose={() => setAsked(null)} onSaved={() => { void refresh(); reload(asked.chat.id); }} />
      )}
      {asked?.what === "note" && (
        <RenameDialog title={`${asked.chat.clientName} için not`} name={asked.note} text={{ label: "Nasıl yazışmalı?", placeholder: "Kısa ve net cevap ister" }}
          hint="Mesajı geldiğinde yanında görünür. Karşı taraf görmez."
          onClose={() => setAsked(null)}
          onSave={async (manualNotes) => { await api.updateProfile(asked.chat.id, { manualNotes }); await refresh(); reload(asked.chat.id); }} />
      )}
      {asked?.what === "renameFolder" && (
        <RenameDialog title="Klasörün adı" name={asked.folder.name} onClose={() => setAsked(null)}
          onSave={async (name) => { await api.saveCompany({ name, chats: asked.folder.chats }, asked.folder.id); await refresh(); reload(asked.folder.id); }} />
      )}
      {asked?.what === "removeChat" && (
        <Confirm {...removeChat(asked.chat)} onClose={() => setAsked(null)}
          onConfirm={() => act(async () => { await api.deleteWorkspace(asked.chat.id); if (showing(asked.chat.id) || route.view === "company") home(); })} />
      )}
      {asked?.what === "removeFolder" && (
        <Confirm {...REMOVE_FOLDER} onClose={() => setAsked(null)}
          onConfirm={() => act(async () => { await api.deleteCompany(asked.folder.id); if (showing(asked.folder.id)) home(); })} />
      )}
      {asked?.what === "people" && (
        <CompanyForm workspaces={workspaces} company={asked.folder} onClose={() => setAsked(null)}
          onSaved={() => { setAsked(null); void refresh(); reload(asked.folder.id); }} />
      )}
      {adding && (
        <CompanyForm
          workspaces={workspaces}
          onClose={() => setAdding(null)}
          onAdded={adding === "chat" ? (ids) => { setAdding(null); void refresh(); go(ids.length === 1 ? { view: "workspace", id: ids[0]! } : { view: "chats" }); } : undefined}
          onSaved={(c) => { setAdding(null); void refresh(); go({ view: "company", id: c.id }); }}
        />
      )}
    </div>
  );
}
