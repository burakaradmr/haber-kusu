import { useEffect, useState } from "react";
import { ArrowLeft, Check, Trash2, TriangleAlert, UserPlus } from "lucide-react";
import type { WorkspaceSummary } from "../../shared/types";
import type { CompanyDetail, Source } from "../../shared/company";
import { api } from "../api";
import { CompanyForm } from "./CompanyForm";
import { Confirm, REMOVE_FOLDER, Rename, Select } from "./controls";
import { btn, when, Who } from "./ui";
import { readable } from "../../shared/media";
import { WaitingList } from "./WaitingView";

interface Props {
  companyId: string;
  workspaces: WorkspaceSummary[];
  onBack: () => void;
  onChanged: () => Promise<void>;
  onOpenChat: (workspaceId: string) => void;
}

const dayName = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });
const capital = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

export function CompanyView({ companyId, workspaces, onBack, onChanged, onOpenChat }: Props) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [pane, setPane] = useState<"brief" | "stream">("brief");

  async function load() {
    try {
      setCompany((await api.company(companyId)).company);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Klasör yüklenemedi.");
    }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [companyId]);

  async function done(s: Source) {
    try {
      await api.handled(s.workspaceId, s.sentAt);
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    }
  }
  async function rename(name: string) {
    const chats = company!.chats.map(({ workspaceId, role, kind }) => ({ workspaceId, role, kind }));
    setCompany((await api.saveCompany({ name, chats }, companyId)).company);
    await onChanged();
  }
  async function remove() {
    try {
      await api.deleteCompany(companyId);
      await onChanged();
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaldırılamadı.");
    }
  }

  const back = (
    <button onClick={onBack} aria-label="Listeye dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
  );
  if (!company) {
    return (
      <div className="flex h-full items-start gap-2 bg-panel p-4">
        {back}
        <p className="py-1.5 text-sm text-dim" role={error ? "alert" : "status"}>{error || "Yükleniyor…"}</p>
      </div>
    );
  }

  const { brief } = company;
  const stream = filter ? company.stream.filter((m) => m.workspaceId === filter) : company.stream;
  const chatName = (id: string) => company.chats.find((c) => c.workspaceId === id)?.name;
  const heading = "mb-2 text-base font-semibold";
  const empty = !brief.waiting.length && !brief.conflicts.length && !brief.promises.length && !brief.news.length;

  return (
    <div className="flex h-full flex-col bg-panel">
      <header className="flex min-h-15 items-center gap-2 border-b border-line px-4 md:px-6">
        {back}
        <div className="min-w-0 flex-1 py-2">
          <div className="flex items-center gap-1">
            <h1 className="truncate text-lg font-semibold leading-tight">{company.name}</h1>
            <Rename label="Klasörün adını değiştir" name={company.name} onSave={rename} />
          </div>
          <p className="truncate text-[0.8125rem] text-dim">
            {company.chats.map((c) => (c.role ? `${c.name} (${c.role})` : c.name)).join(", ")}
          </p>
        </div>
        <button onClick={() => setEditing(true)} className={btn.quiet} aria-label="Kişi ekle veya çıkar">
          <UserPlus className="size-4" /> <span className="hidden sm:inline">Kişi ekle veya çıkar</span>
        </button>
        <Confirm {...REMOVE_FOLDER} onConfirm={() => void remove()}>
          <button aria-label="Klasörü kaldır" title="Klasörü kaldır" className={btn.icon}><Trash2 className="size-4" /></button>
        </Confirm>
      </header>
      <div role="tablist" aria-label="Klasör" className="flex gap-5 border-b border-line px-4 lg:hidden">
        {([["brief", "Özet"], ["stream", "Konuşmalar"]] as const).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={pane === key} onClick={() => setPane(key)}
            className={`-mb-px border-b-2 py-2.5 text-sm font-medium ${pane === key ? "border-act text-ink" : "border-transparent text-dim"}`}>
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="bg-badbg px-4 py-2 text-sm text-bad md:px-6">{error}</p>}

      <div className="flex min-h-0 flex-1">
        <div className={`${pane === "brief" ? "block" : "hidden"} min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 lg:block`}>
          <div className="mx-auto max-w-2xl space-y-9">
            <section aria-labelledby="waiting">
              <h2 id="waiting" className={heading}>Senden cevap bekleyenler</h2>
              {brief.waiting.length === 0
                ? <p className="text-ink2">Cevap yazmadığın kimse yok.</p>
                : <WaitingList items={brief.waiting} onOpen={(s) => onOpenChat(s.workspaceId)} onDone={(s) => void done(s)} />}
            </section>

            {brief.conflicts.length > 0 && (
              <section aria-labelledby="conflicts">
                <h2 id="conflicts" className={heading}>Farklı gün söylediler</h2>
                <ul className="space-y-3">
                  {brief.conflicts.map((c) => (
                    <li key={c.topic} className="rounded-lg bg-waitbg p-4">
                      <p className="flex items-center gap-2 font-semibold text-wait2">
                        <TriangleAlert className="size-4" /> {capital(c.topic)} için netleştir
                      </p>
                      <table className="mt-3 w-full text-left text-sm">
                        <tbody>
                          {c.sides.map((s) => (
                            <tr key={s.messageId} className="align-top">
                              <th scope="row" className="w-40 py-1.5 pr-4 font-semibold">{dayName(s.day)}</th>
                              <td className="py-1.5">
                                <Who s={s} />
                                <span className="block text-ink2">“{s.text}”</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {brief.promises.length > 0 && (
              <section aria-labelledby="promises">
                <h2 id="promises" className={heading}>Senin verdiğin sözler</h2>
                <ul className="divide-y divide-line border-y border-line">
                  {brief.promises.map((s) => (
                    <li key={s.messageId} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p>{s.text}</p>
                        <p className="text-sm text-dim">{chatName(s.workspaceId)}, {when(s.sentAt)}</p>
                      </div>
                      <button onClick={() => void done(s)} className={btn.quiet}><Check className="size-4" /> Halledildi</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {brief.news.length > 0 && (
              <section aria-labelledby="news">
                <h2 id="news" className={heading}>Kararlar ve tarihler</h2>
                <ul className="divide-y divide-line border-y border-line">
                  {brief.news.map((s) => (
                    <li key={s.messageId} className="py-3">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <Who s={s} /> <span className="shrink-0 text-dim">{when(s.sentAt)}</span>
                      </div>
                      <p className="mt-0.5">{s.text}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {empty && company.stream.length === 0 && (
              <p className="max-w-prose text-sm text-dim">Bu klasördekilerden yeni mesaj geldikçe istekler, sözler ve tarihler burada birikir.</p>
            )}
          </div>
        </div>

        <section aria-labelledby="stream" className={`${pane === "stream" ? "flex" : "hidden"} w-full flex-col border-line bg-sub lg:flex lg:w-88 lg:border-l`}>
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
            <h2 id="stream" className="text-sm font-semibold">Bütün konuşmalar</h2>
            <Select label="Kişiye göre süz" value={filter} onChange={setFilter} className="h-9 w-auto max-w-48" options={[{ value: "", label: "Hepsi" }, ...company.chats.map((c) => ({ value: c.workspaceId, label: c.name }))]} />
          </div>
          <ol className="min-h-0 flex-1 overflow-y-auto">
            {[...stream].reverse().map((m) => (
              <li key={m.messageId}>
                <button onClick={() => onOpenChat(m.workspaceId)} className="w-full border-b border-line px-4 py-3 text-left text-sm hover:bg-panel">
                  <span className="flex items-baseline justify-between gap-3">
                    {m.mine ? <span className="font-semibold text-act">Sen, {chatName(m.workspaceId)}</span> : <Who s={m} />}
                    <span className="shrink-0 text-xs text-dim">{when(m.sentAt)}</span>
                  </span>
                  <span className="mt-0.5 block leading-relaxed">{readable(m.text)}</span>
                </button>
              </li>
            ))}
          </ol>
          {stream.length === 0 && <p className="flex-1 px-4 py-4 text-sm text-dim">Henüz mesaj yok.</p>}
        </section>
      </div>
      {editing && (
        <CompanyForm
          workspaces={workspaces}
          company={company}
          onClose={() => setEditing(false)}
          onSaved={(c) => { setCompany(c); setFilter(""); setEditing(false); void onChanged(); }}
        />
      )}
    </div>
  );
}
