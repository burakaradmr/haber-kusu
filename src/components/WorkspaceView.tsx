import { HistoryPanel } from "./HistoryPanel";
import { MemoryPanel } from "./MemoryPanel";
import { DigestPanel } from "./DigestPanel";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Bookmark, Info,
  Calendar,
  Check,
  CheckSquare,
  Copy,
  ListTodo,
  Download,
  FileText,
  Flag,
  FlagOff,
  MessageSquare,
  Plus,
  Send,
  EyeOff,
  Star,
  Trash2,
  Upload,
  PenLine,
  X,
} from "lucide-react";
import { wantsReply } from "../../shared/asks";
import type { TodoItem, WorkspaceDetail } from "../../shared/types";
import { api } from "../api";
import { MessageBody, download } from "./Media";
import { readable, mediaLabel } from "../../shared/media";
import { TaskDialog, TaskRow } from "./Tasks";

import type { CompanySummary } from "../../shared/company";
import { CheckField, Confirm, ContextMenu, DateTime, field, MenuButton, removeChat, Rename, Select, type MenuItem } from "./controls";
import { Avatar, btn, removable } from "./ui";

interface Props {
  workspaceId: string;
  /** Açılınca bu mesaja gidilir. */
  message?: string;
  /** Yapılacaklar sayfasının içinde açıldıysa. */
  embedded?: boolean;
  folder?: CompanySummary;
  onBack: () => void;
  onFolder: (id: string) => void;
  onChanged: () => Promise<void>;
  onRemoved: () => void;
}

type TabKey = "hafiza" | "sohbet" | "yapilacaklar" | "takvim" | "dosyalar";

/** Uygulama yerel adresten açıldığında pano arayüzü kapalıdır; o zaman eski yolla kopyalanır. */
function copy(text: string) {
  if (navigator.clipboard) return void navigator.clipboard.writeText(text);
  // Menü kapanıp odağı bıraktıktan sonra.
  setTimeout(() => {
    const box = document.createElement("textarea");
    box.value = text;
    box.style.position = "fixed";
    box.style.opacity = "0";
    document.body.append(box);
    box.select();
    document.execCommand("copy");
    box.remove();
  }, 150);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function WorkspaceView({ workspaceId, folder, message, embedded = false, onBack, onFolder, onChanged, onRemoved }: Props) {
  const [ws, setWs] = useState<WorkspaceDetail | null>(null);
  const [tab, setTab] = useState<TabKey>("sohbet");
  const [error, setError] = useState("");
  const [actionMessage, setActionMessage] = useState<{
    kind: "err" | "warn" | "ok";
    text: string;
  } | null>(null);

  // Chat state
  const [replyText, setReplyText] = useState("");
  const [draftInstruction, setDraftInstruction] = useState("");
  const [draftMeta, setDraftMeta] = useState<{ context: string; model: string } | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [isAiDraft, setIsAiDraft] = useState(false);
  const [sendAsInbound, setSendAsInbound] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [info, setInfo] = useState(() => !embedded && innerWidth >= 1440);
  const messageListRef = useRef<HTMLDivElement | null>(null);

  // Profile state
  const notesDirty=useRef(false);
  const target=useRef<string|null>(message??null);
  const [manualNotes, setManualNotes] = useState("");
  const [notesSaved, setNotesSaved] = useState(false);

  // Todo state
  const [dialog, setDialog] = useState<{ task?: TodoItem; message?: string } | null>(null);
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractNote, setExtractNote] = useState("");

  // Calendar state
  const [evtTitle, setEvtTitle] = useState("");
  const [evtDesc, setEvtDesc] = useState("");
  const [evtStarts, setEvtStarts] = useState(() => {
    const d = new Date(Date.now() + 86_400_000);
    d.setHours(14, 0, 0, 0);
    return toLocalDateTimeInput(d);
  });
  const [evtType, setEvtType] = useState<"toplanti" | "teslim" | "hatirlatma">("toplanti");

  // File state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileNote, setFileNote] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);

  function reportError(err: unknown) {
    setActionMessage({
      kind: "err",
      text: err instanceof Error ? err.message : "İşlem tamamlanamadı.",
    });
  }

  async function safeAction(action: () => Promise<void>) {
    try {
      await action();
    } catch (err) {
      reportError(err);
    }
  }

  async function load() {
    try {
      const { workspace } = await api.getWorkspace(workspaceId);
      setWs(workspace);
      if(!notesDirty.current)setManualNotes(workspace.profile?.manualNotes || "");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    void load();
  }, [workspaceId]);

  useEffect(() => {
    if (tab !== "sohbet" || !ws) return;
    const el = messageListRef.current;
    if(target.current){
      const node=document.getElementById("message-"+target.current);
      target.current=null;
      node?.scrollIntoView({block:"center"});
      node?.animate([{background:"var(--flash)"},{background:"transparent"}],2200);
    }else if (el) el.scrollTop = el.scrollHeight;
  }, [ws?.messages.length, tab]);

  useEffect(()=>{
    if(!ws?.whatsappJid)return;
    const timer=setInterval(async()=>{
      if(document.hidden)return;
      try{
        const result=await api.activity(workspaceId);
        if(result.count!==ws.messages.length || result.unread!==ws.unreadCount || result.files!==ws.files.length) await load();
      }catch{ /* a transient network failure should not erase a pending reply */ }
    },10000);
    return ()=>clearInterval(timer);
  },[workspaceId,ws?.whatsappJid,ws?.messages.length,ws?.unreadCount,ws?.files.length]);

  // Sohbeti açmak okumaktır. Çok birikmişse sayı kalır ki "özetle" kullanılabilsin.
  const seen = ws && ws.unreadCount > 0 && ws.unreadCount <= 20 ? ws.lastInboundId : undefined;
  useEffect(() => {
    if (!seen || document.hidden) return;
    void safeAction(async () => { await api.markRead(workspaceId, seen); await load(); await onChanged(); });
  }, [workspaceId, seen]);

  const back = !embedded && (
    <button onClick={onBack} aria-label="Geri dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
  );
  if (error || !ws) {
    return (
      <div className="flex h-full items-start gap-2 bg-panel p-4">
        {back}
        <p role={error ? "alert" : "status"} className={`py-1.5 text-sm ${error ? "text-bad" : "text-dim"}`}>{error || "Yükleniyor…"}</p>
      </div>
    );
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!replyText.trim() || !ws || sending) return;
    setSending(true);
    setActionMessage(null);
    try {
      const res = await api.sendMessage(ws.id, {
        body: replyText.trim(),
        direction: sendAsInbound ? "inbound" : "outbound",
        aiGenerated: !sendAsInbound && isAiDraft,
      });
      setReplyText("");
      setIsAiDraft(false);
      setDraftMeta(null);
      if (res.whatsappWarning) {
        setActionMessage({ kind: "warn", text: res.whatsappWarning });
      }
      await load();
      await onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setSending(false);
    }
  }

  async function handleGenerateDraft() {
    if (!ws) return;
    setDraftBusy(true);
    setDraftMeta(null);
    setActionMessage(null);
    try {
      const res = await api.generateDraft(ws.id, draftInstruction);
      setReplyText(res.draft);
      setIsAiDraft(true);
      setSendAsInbound(false);
      setDraftMeta({ context: res.appliedContext, model: res.usedModel });
    } catch (err) {
      reportError(err);
    } finally {
      setDraftBusy(false);
    }
  }

  async function handleSaveNotes() {
    if (!ws) return;
    try {
      await api.updateProfile(ws.id, { manualNotes });
      notesDirty.current=false;
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2000);
      await load();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleExtractTodos() {
    if (!ws) return;
    setExtractBusy(true);
    setExtractNote("");
    setActionMessage(null);
    try {
      const res = await api.extractTodos(ws.id);
      setExtractNote(
        res.created.length > 0
          ? `${res.created.length} yeni yapılacak bulundu.`
          : "Sohbette yeni bir yapılacak bulunamadı."
      );
      await load();
      await onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setExtractBusy(false);
    }
  }

  async function handleAddEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!evtTitle.trim() || !evtStarts || !ws) return;
    try {
      await api.addEvent(ws.id, {
        title: evtTitle.trim(),
        description: evtDesc.trim(),
        startsAt: new Date(evtStarts).toISOString(),
        eventType: evtType,
      });
      setEvtTitle("");
      setEvtDesc("");
      await load();
      await onChanged();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !ws) return;
    setUploadBusy(true);
    try {
      await api.uploadFile(ws.id, file, fileNote);
      setFileNote("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      await load();
      await onChanged();
    } catch (err) {
      reportError(err);
    } finally {
      setUploadBusy(false);
    }
  }

  const pinned=new Set(ws.memory.filter(f=>f.state==="pinned").map(f=>f.messageId));
  // Son cevabından sonra gelen ve kapatılmamış istekler sohbetin içinde işaretlenir.
  const lastReply=ws.messages.reduce((t,m)=>m.direction==="outbound"&&!m.failed&&m.sentAt>t?m.sentAt:t,ws.handledAt??"");
  const closed=new Set(ws.memory.filter(f=>f.state==="closed").map(f=>f.messageId));
  const isWaiting=(m:WorkspaceDetail["messages"][number])=>m.direction==="inbound"&&!m.archived&&m.sentAt>lastReply&&!closed.has(m.id)&&wantsReply(m.body);
  // Bitenler listenin sonunda; ters çevrilince aynı mesajdan açık kalan iş varsa o görünür.
  const tasked=new Map([...ws.todos].reverse().flatMap(t=>t.messageId?[[t.messageId,t] as const]:[]));
  const quoted=ws.messages.find(m=>m.id===(dialog?.message??dialog?.task?.messageId));
  const media=new Map(ws.files.flatMap(f=>f.messageId?[[f.messageId,f] as const]:[]));
  // Ses ve çıkartma sohbette durur; dosya listesini doldurmaz.
  const listed=ws.files.filter(f=>f.kind!=="audio"&&f.kind!=="sticker");
  const isGroup=!!ws.whatsappJid?.endsWith("@g.us");
  const role=folder?.chats.find(c=>c.workspaceId===ws.id)?.role;
  const names=[...new Set(ws.messages.filter(m=>m.direction==="inbound").map(m=>m.senderName))].sort((a,b)=>a.localeCompare(b,"tr"));
  const tabs: Array<{ key: TabKey; label: string; count: number; icon: typeof MessageSquare }> = [
    { key: "sohbet", label: "Sohbet", count: ws.messages.length, icon: MessageSquare },
    {key:"hafiza",label:"Hafıza",count:ws.memory.filter(f=>f.state!=="closed").length,icon:Bookmark},
    {
      key: "yapilacaklar",
      label: "Yapılacaklar",
      count: ws.todos.filter((t) => !t.completed).length,
      icon: CheckSquare,
    },
    {
      key: "takvim",
      label: "Takvim",
      count: ws.events.filter((e) => !e.completed).length,
      icon: Calendar,
    },
    { key: "dosyalar", label: "Dosyalar", count: listed.length, icon: FileText },
  ];

  return (
    <div className="flex h-full flex-col bg-panel">
      <header className="flex min-h-15 items-center gap-3 border-b border-line px-4 md:px-5">
        {back}
        <Avatar name={ws.clientName} color={ws.avatarColor} group={isGroup} />
        <div className="min-w-0 flex-1 py-2">
          <div className="flex items-center gap-1">
            <h1 className="truncate text-base font-semibold leading-tight">{ws.clientName}</h1>
            <Rename
              label="Adı ve açıklamayı değiştir"
              name={ws.clientName}
              note={folder && {
                value: role ?? "",
                label: isGroup ? "Ne grubu?" : "Kim?",
                placeholder: isGroup ? "Aile, sınıf, yönetim kurulu" : "Öğretmen, başkan, muhasebeci",
              }}
              hint={`Yalnız bu uygulamada değişir. WhatsApp'taki adı: ${ws.whatsappGroupName}`}
              onSave={async (name, note) => { await api.label(ws.id, name, folder ? note : undefined); await load(); await onChanged(); }}
            />
          </div>
          <p className="truncate text-[0.8125rem] text-dim">
            {role || (isGroup ? "Grup" : "Kişi")}
            {folder && <>, <button onClick={() => onFolder(folder.id)} className="underline underline-offset-2 hover:text-ink">{folder.name}</button></>}
          </p>
        </div>
        {removable(ws) && (
          <Confirm {...removeChat(ws)} onConfirm={() => void safeAction(async () => { await api.deleteWorkspace(ws.id); await onChanged(); onRemoved(); })}>
            <button aria-label={removeChat(ws).action} title={removeChat(ws).action} className={btn.icon}>{ws.matchedPrefix === "@" ? <EyeOff className="size-4" /> : <Trash2 className="size-4" />}</button>
          </Confirm>
        )}
        <button onClick={() => void safeAction(async () => { await api.star(ws.id, !ws.important); await load(); await onChanged(); })}
          aria-pressed={ws.important} aria-label={ws.important ? "Yıldızı kaldır" : "Öne al"} title={ws.important ? "Yıldızı kaldır" : "Öne al"} className={btn.icon}>
          <Star className={`size-4.5 ${ws.important ? "fill-current text-wait" : ""}`} />
        </button>
        <button onClick={() => setInfo(!info)} aria-pressed={info} aria-label="Kişi bilgisi" title="Kişi bilgisi" className={`${btn.icon} ${info ? "bg-act/10 text-act" : ""}`}><Info className="size-5" /></button>
      </header>
      <div role="tablist" aria-label="Sohbet bölümleri" className="flex gap-5 overflow-x-auto border-b border-line px-4 md:px-5">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`-mb-px shrink-0 border-b-2 py-2.5 text-sm font-medium ${tab === t.key ? "border-act text-ink" : "border-transparent text-dim hover:text-ink"}`}>
            {t.label}{t.key !== "sohbet" && t.count > 0 && <span className="ml-1.5 tabular-nums text-dim">{t.count}</span>}
          </button>
        ))}
      </div>
      {actionMessage && (
        <div role="alert" className={`flex items-center justify-between gap-3 px-4 py-2 text-sm md:px-5 ${
          actionMessage.kind === "err" ? "bg-badbg text-bad" : actionMessage.kind === "warn" ? "bg-waitbg text-wait2" : "bg-mine text-act2"}`}>
          <span>{actionMessage.text}</span>
          <button type="button" onClick={() => setActionMessage(null)} className="shrink-0 p-1" aria-label="Uyarıyı kapat"><X className="size-4" /></button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div className={`min-w-0 flex-1 ${tab === "sohbet" ? "flex flex-col" : "overflow-y-auto p-4 md:p-5"}`}>
          {tab==="hafiza"&&<MemoryPanel ws={ws} refresh={async()=>{await load();await onChanged()}} go={id=>{target.current=id;setTab("sohbet")}}/>}
          {tab === "sohbet" && (
            <>
              <DigestPanel key={ws.id} ws={ws} reload={load} onChanged={onChanged} />
              <div ref={messageListRef} className="min-h-0 flex-1 overflow-y-auto bg-canvas px-4 py-4 md:px-6">
                {ws.messages.length === 0 && <p className="py-10 text-center text-sm text-dim">Henüz mesaj yok. Yeni mesajlar buraya düşer.</p>}
                {ws.messages.map((m, i) => {
                  const isOut = m.direction === "outbound";
                  const prev = ws.messages[i - 1];
                  const newDay = !prev || new Date(prev.sentAt).toDateString() !== new Date(m.sentAt).toDateString();
                  const follows = !newDay && prev.direction === m.direction && prev.senderName === m.senderName;
                  const waiting = isWaiting(m);
                  const marked = pinned.has(m.id);
                  const menu: MenuItem[] = [
                    { label: "Yapılacak ekle", icon: ListTodo, run: () => setDialog({ message: m.id }) },
                    ...(m.failed ? [] : [{ label: marked ? "Önemli işaretini kaldır" : "Önemli işaretle", icon: marked ? FlagOff : Flag, run: () => void safeAction(async () => { await api.memory(ws.id, m.id, marked ? "suggested" : "pinned"); await load(); await onChanged(); }) }]),
                    ...(mediaLabel(m.body) ? [] : [{ label: "Kopyala", icon: Copy, run: () => copy(m.body) }]),
                  ];
                  return (
                    <div key={m.id}>
                      {newDay && (
                        <p className="py-3 text-center text-xs font-medium text-dim">
                          {new Date(m.sentAt).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "long" })}
                        </p>
                      )}
                      <div id={`message-${m.id}`} tabIndex={-1} className={`group flex items-center gap-1 ${isOut ? "flex-row-reverse" : ""} ${follows ? "mt-0.5" : "mt-2.5"}`}>
                        <ContextMenu items={menu}><div className={`max-w-[min(85%,36rem)] rounded-lg px-3 py-1.5 text-[0.9375rem] leading-snug ${
                          marked ? "bg-badbg ring-1 ring-destructive/25" : waiting ? "bg-waitbg" : isOut ? "bg-mine" : "bg-panel"}`}>
                          {isGroup && !isOut && !follows && <p className="mb-0.5 text-[0.8125rem] font-semibold text-act">{m.senderName}</p>}
                          <MessageBody body={m.body} file={media.get(m.id)} />
                          <p className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 text-xs text-dim">
                            {marked && <span className="inline-flex items-center gap-1 font-semibold text-destructive"><Flag className="size-3.5 fill-current" />Önemli</span>}
                            {waiting && (
                              <>
                                <span className="font-semibold text-wait">Cevap bekliyor</span>
                                <button type="button" className="font-medium text-ink underline underline-offset-2"
                                  onClick={() => safeAction(async () => { await api.memory(ws.id, m.id, "closed"); await load(); await onChanged(); })}>Halledildi</button>
                              </>
                            )}
                            {m.failed && <span className="font-semibold text-bad">Gönderilemedi</span>}
                            {m.archived && <span>Arşiv</span>}
                            {tasked.has(m.id) && <button type="button" onClick={() => setTab("yapilacaklar")} className="inline-flex items-center gap-1 font-medium text-act"><ListTodo className="size-3.5" />{tasked.get(m.id)!.completed ? "Yapıldı" : "Yapılacak"}</button>}
                            <time dateTime={m.sentAt}>{new Date(m.sentAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</time>
                          </p>
                        </div></ContextMenu>
                        <MenuButton items={menu} label="Mesaj seçenekleri" className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60" />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-line p-3 md:px-5">
                {drafting && (
                  <div className="mb-2 flex gap-2">
                    <input autoFocus value={draftInstruction} onChange={(e) => setDraftInstruction(e.target.value)} aria-label="Taslak için yönlendirme"
                      onKeyDown={(e) => { if (e.key === "Enter" && !draftBusy) { e.preventDefault(); void handleGenerateDraft(); } }}
                      placeholder="Ne yazsın? Boş bırakabilirsin" className="h-9 min-w-0 flex-1 rounded-md border border-line px-3 text-sm" />
                    <button type="button" onClick={handleGenerateDraft} disabled={draftBusy} className={btn.plain}>{draftBusy ? "Yazılıyor…" : "Taslağı yaz"}</button>
                  </div>
                )}
                {draftMeta && <p className="mb-2 text-xs text-dim">Taslak hazır, göndermeden önce oku. Dikkate alınan: {draftMeta.context}</p>}
                <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                  <button type="button" onClick={() => setDrafting(!drafting)} aria-pressed={drafting} aria-label="Taslak yazdır" title="Taslak yazdır" className={`${btn.icon} mb-0.5 ${drafting ? "bg-act/10 text-act" : ""}`}><PenLine className="size-4.5" /></button>
                  <textarea
                    rows={Math.min(6, Math.max(1, replyText.split("\n").length, Math.ceil(replyText.length / 60)))}
                    value={replyText}
                    onChange={(e) => { setReplyText(e.target.value); if (isAiDraft) setIsAiDraft(false); }}
                    aria-label="Mesaj"
                    placeholder={sendAsInbound ? `${ws.clientName} yazmış gibi…` : "Mesaj yaz"}
                    className="min-w-0 flex-1 resize-none rounded-md border border-line px-3 py-2 text-[0.9375rem] leading-snug"
                  />
                  <button type="submit" disabled={!replyText.trim() || sending} className={`${btn.primary} mb-0.5`}>
                    <Send className="size-4" /> {sending ? "Gönderiliyor…" : sendAsInbound ? "Ekle" : ws.whatsappJid ? "Gönder" : "Kaydet"}
                  </button>
                </form>
                {!ws.whatsappJid && (
                  <div className="mt-2"><CheckField checked={sendAsInbound} onChange={setSendAsInbound}>Karşı taraftan gelmiş gibi ekle (deneme sohbeti)</CheckField></div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: YAPILACAKLAR */}
          {tab === "yapilacaklar" && (
            <div className="mx-auto max-w-2xl">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setDialog({})} className={btn.primary}><Plus className="size-4" /> Yapılacak ekle</button>
                <button type="button" onClick={handleExtractTodos} disabled={extractBusy} className={btn.quiet}>{extractBusy ? "Aranıyor…" : "Sohbetten yapılacak bul"}</button>
              </div>
              {extractNote && <p role="status" className="mb-4 text-sm text-ink2">{extractNote}</p>}
              <ul className="space-y-2">
                {ws.todos.map((t) => {
                  const change = (job: () => Promise<unknown>) => void safeAction(async () => { await job(); await load(); await onChanged(); });
                  const edit = () => setDialog({ task: t });
                  return (
                    <li key={t.id}>
                      <TaskRow task={t} onOpen={edit} onEdit={edit} onStatus={(status) => change(() => api.saveTask(t.id, { status }))} onDelete={() => change(() => api.deleteTodo(t.id))}
                        onMessage={t.messageId ? () => { target.current = t.messageId!; setTab("sohbet"); } : undefined} />
                    </li>
                  );
                })}
              </ul>
              {ws.todos.length === 0 && <p className="py-4 leading-relaxed text-ink2">Henüz yapılacak yok. Sohbette bir mesaja sağ tıklayıp (telefonda basılı tutup) “Yapılacak ekle” diyebilirsin.</p>}
            </div>
          )}

          {/* TAB 3: TAKVİM */}
          {tab === "takvim" && (
            <div className="mx-auto max-w-2xl">
              <h2 className="mb-4 text-base font-semibold text-ink">
                Toplantılar & Teslim Tarihleri
              </h2>

              <form onSubmit={handleAddEvent} className="mb-5 grid grid-cols-1 gap-2.5 rounded-md bg-sub p-3.5 sm:grid-cols-12">
                <input
                  required
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="Etkinlik veya teslim başlığı..."
                  className={`${field} sm:col-span-12`}
                />
                <DateTime label="Tarih ve saat" value={evtStarts} onChange={setEvtStarts} className="sm:col-span-7" />
                <Select
                  label="Tür"
                  value={evtType}
                  onChange={(v) => setEvtType(v as "toplanti" | "teslim" | "hatirlatma")}
                  className="sm:col-span-5"
                  options={[{ value: "toplanti", label: "Toplantı" }, { value: "teslim", label: "Teslim tarihi" }, { value: "hatirlatma", label: "Hatırlatma" }]}
                />
                <input
                  value={evtDesc}
                  onChange={(e) => setEvtDesc(e.target.value)}
                  placeholder="Kısa not / gündem (opsiyonel)"
                  className={`${field} sm:col-span-9`}
                />
                <button
                  type="submit"
                  className="rounded-lg bg-act px-3 py-1.5 text-xs font-semibold text-onact hover:bg-act2 sm:col-span-3"
                >
                  Takvime Ekle
                </button>
              </form>

              <div className="space-y-2.5">
                {ws.events.map((ev) => (
                  <div
                    key={ev.id}
                    className={`flex items-start justify-between gap-3 rounded-md border px-4 py-3 ${
                      ev.completed ? "border-line bg-sub opacity-65" : "border-line bg-panel"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() =>
                          void safeAction(async () => {
                            await api.toggleEvent(ev.id, !ev.completed);
                            await load();
                            await onChanged();
                          })
                        }
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          ev.completed
                            ? "border-act bg-act text-onact"
                            : "border-line"
                        }`}
                      >
                        {ev.completed && <Check className="h-3.5 w-3.5" />}
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-dim/12 px-2 py-0.5 text-xs font-semibold text-dim">
                            {formatTime(ev.startsAt)}
                          </span>
                          <span className="text-xs font-medium text-dim">
                            {ev.eventType === "teslim"
                              ? "Teslim"
                              : ev.eventType === "hatirlatma"
                                ? "Hatırlatma"
                                : "Toplantı"}
                          </span>
                        </div>
                        <h3 className={`mt-1 text-sm font-semibold ${ev.completed ? "line-through text-dim" : "text-ink"}`}>
                          {ev.title}
                        </h3>
                        {ev.description && <p className="text-xs text-dim">{ev.description}</p>}
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        void safeAction(async () => {
                          await api.deleteEvent(ev.id);
                          await load();
                          await onChanged();
                        })
                      }
                      className="text-dim hover:text-bad"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                {ws.events.length === 0 && (
                  <p className="py-8 text-center text-sm text-dim">Henüz takvim kaydı yok.</p>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: DOSYALAR */}
          {tab === "dosyalar" && (
            <div className="mx-auto max-w-2xl">
              <h2 className="mb-4 text-base font-semibold text-ink">Dosyalar & Ekler</h2>

              <div className="mb-5 flex flex-col gap-2.5 rounded-md border border-dashed border-line bg-sub p-4 sm:flex-row sm:items-center">
                <input
                  value={fileNote}
                  onChange={(e) => setFileNote(e.target.value)}
                  placeholder="Dosya notu (opsiyonel, ör. 'Onaylı teklif v3')"
                  className="flex-1 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs focus:border-act focus:outline-none"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-act px-4 py-2 text-xs font-semibold text-onact hover:bg-act2 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploadBusy ? "Yükleniyor..." : "Dosya Yükle"}
                </button>
              </div>

              <div className="space-y-2.5">
                {listed.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-line px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-dim" />
                        <span className="truncate text-sm font-semibold text-ink">
                          {f.originalName}
                        </span>
                        <span className="rounded bg-sub px-1.5 py-0.5 text-xs font-medium text-dim">
                          {f.source === "whatsapp" ? "WhatsApp Eki" : "Yükleme"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-dim">
                        {formatBytes(f.sizeBytes)} · {f.uploadedBy}
                        {f.note ? ` · ${f.note}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        {...download(f)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:border-act hover:text-act"
                      >
                        <Download className="h-3.5 w-3.5" />
                        İndir
                      </a>
                      <button
                        onClick={() =>
                          void safeAction(async () => {
                            await api.deleteFile(f.id);
                            await load();
                            await onChanged();
                          })
                        }
                        className="p-1.5 text-dim hover:text-bad"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
                {listed.length === 0 && (
                  <p className="py-8 text-center text-sm text-dim">Henüz dosya eklenmemiş.</p>
                )}
              </div>
            </div>
          )}
        </div>

        {info && (
          <aside aria-label="Kişi bilgisi" className="absolute inset-0 z-10 overflow-y-auto border-line bg-panel text-sm md:left-auto md:w-80 md:border-l xl:static xl:shrink-0">
            <div className="p-5">
              <h2 className="mb-3 font-semibold">Nasıl yazışıyor?</h2>
              {isGroup && names.length > 0 && (
                <div className="mb-4 text-dim">Gruptan kim?
                  <Select label="Gruptan kim?" value={ws.contact ?? ""} className="mt-1"
                    options={[{ value: "", label: "Seçilmedi" }, ...names.map((n) => ({ value: n, label: n }))]}
                    onChange={(selected) => void safeAction(async () => {
                      if (notesDirty.current) throw new Error("Önce notu kaydet.");
                      await api.contact(ws.id, selected || null); setDraftMeta(null); if (isAiDraft) { setReplyText(""); setIsAiDraft(false); } await load();
                    })} />
                </div>
              )}
              {ws.habits.traits.length > 0 ? (
                <ul className="space-y-4">
                  {ws.habits.traits.map((t) => (
                    <li key={t.text}>
                      <p className="font-medium">{t.text}</p>
                      <p className="text-[0.8125rem] text-dim">{t.asked ? "Kendisi söyledi" : `Son ${ws.habits.looked} mesajının ${t.hits} tanesinde`}</p>
                      {t.examples.map((m) => (
                        <button key={m.id} onClick={() => { target.current = m.id; setTab("sohbet"); setInfo(false); }}
                          title="Mesaja git" className="mt-1.5 line-clamp-2 w-full break-words border-l-2 border-line pl-2.5 text-left text-ink2 hover:border-act hover:text-ink">{m.text}</button>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="leading-relaxed text-ink2">
                  {isGroup && !ws.contact
                    ? names.length ? "Birini seçersen onun mesajlarına bakılır." : "Bu gruptan henüz mesaj gelmedi."
                    : ws.habits.looked < 10
                      ? `Bir şey söylemek için erken. ${ws.habits.looked} yazılı mesajı var, en az 10 gerekiyor.`
                      : `${ws.habits.looked} mesajına bakıldı, belirgin bir alışkanlık görülmedi.`}
                </p>
              )}
              <label className="mt-5 block border-t border-line pt-4 font-medium">Notun
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={manualNotes}
                  onChange={(e) => { notesDirty.current = true; setManualNotes(e.target.value); }}
                  placeholder="Kısa ve net cevap ister"
                  className="mt-1.5 w-full rounded-lg border border-line bg-sub p-2.5 font-normal focus:border-act focus:outline-none"
                />
              </label>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] text-dim">Mesajı gelince yanında görünür.</span>
                <button type="button" onClick={handleSaveNotes} className={btn.quiet}>{notesSaved ? "Kaydedildi" : "Kaydet"}</button>
              </div>
            </div>
            <HistoryPanel ws={ws} reload={load} onChanged={onChanged} />
          </aside>
        )}
      </div>
      {dialog && (
        <TaskDialog chat={ws.id} task={dialog.task} onClose={() => setDialog(null)} onSaved={() => void load().then(onChanged)}
          message={quoted && { id: quoted.id, who: quoted.senderName, mine: quoted.direction === "outbound", text: mediaLabel(quoted.body) ? readable(quoted.body) : quoted.body }} />
      )}
    </div>
  );
}
