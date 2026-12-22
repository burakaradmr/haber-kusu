import { useEffect, useState } from "react";
import type { AppSettings } from "../../shared/types";
import { api } from "../api";
import { Select } from "./controls";
import { btn } from "./ui";

const field = "mt-1 w-full rounded-md border border-line bg-panel px-3 py-2 text-sm text-ink";

/** WhatsApp'a bağlanmadan denemek için: elle sohbet açma ve gelen mesaj taklidi. */
export function TestTools(props: { onChanged: () => Promise<void>; onOpenChat: (id: string) => void }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  useEffect(() => { void api.getSettings().then((r) => setSettings(r.settings)); }, []);
  return settings && <Tools settings={settings} {...props} />;
}

function Tools({ settings, onChanged, onOpenChat }: {
  settings: AppSettings;
  onChanged: () => Promise<void>;
  onOpenChat: (id: string) => void;
}) {
  const prefixes = settings.prefixes.filter((p) => !p.startsWith("="));
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [prefix, setPrefix] = useState("");
  const [chat, setChat] = useState(`${prefixes[0] ?? "ABC"} ${settings.separator} Mehmet`);
  const [sender, setSender] = useState("Mehmet");
  const [body, setBody] = useState("Yarın 15:00'te kısa bir görüşme yapabilir miyiz?");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function run(e: React.FormEvent, fn: () => Promise<void>) {
    e.preventDefault();
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const create = (e: React.FormEvent) =>
    run(e, async () => {
      const { workspace } = await api.createWorkspace({
        clientName: name.trim(),
        companyOrRole: role.trim() || undefined,
        prefix: prefix || prefixes[0],
      });
      await onChanged();
      onOpenChat(workspace.id);
    });
  const simulate = (e: React.FormEvent) =>
    run(e, async () => {
      const res = await api.ingestWhatsApp({ chatName: chat.trim(), senderName: sender.trim() || "Kişi", body: body.trim(), autoProfile: true });
      await onChanged();
      setNote(res.accepted ? `"${chat}" sohbetine mesaj düştü.` : `Alınmadı: ${res.reason}`);
    });

  return (
    <details className="mt-6 rounded-lg border border-line bg-panel p-5 text-sm">
      <summary className="font-semibold">WhatsApp olmadan dene</summary>
      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <form onSubmit={simulate} className="space-y-3">
          <h3 className="font-semibold">Gelen mesaj taklidi</h3>
          <label className="block text-dim">Sohbet adı<input required value={chat} onChange={(e) => setChat(e.target.value)} className={field} /></label>
          <label className="block text-dim">Gönderen<input required value={sender} onChange={(e) => setSender(e.target.value)} className={field} /></label>
          <label className="block text-dim">Mesaj<textarea required rows={2} value={body} onChange={(e) => setBody(e.target.value)} className={field} /></label>
          <button disabled={busy} className={btn.plain}>Mesajı düşür</button>
        </form>
        {prefixes.length > 0 && (
          <form onSubmit={create} className="space-y-3">
            <h3 className="font-semibold">Elle sohbet aç</h3>
            <div className="text-dim">Ön ek
              <Select label="Ön ek" value={prefix || prefixes[0]!} onChange={setPrefix} className="mt-1" options={prefixes.map((p) => ({ value: p, label: p }))} />
            </div>
            <label className="block text-dim">Kişi adı<input required value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
            <label className="block text-dim">Kim? (isteğe bağlı)<input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Örn: Öğretmen, dernek başkanı" className={field} /></label>
            <button disabled={busy} className={btn.plain}>Sohbeti aç</button>
          </form>
        )}
      </div>
      <p role="status" className="mt-3 text-ink2">{note}</p>
    </details>
  );
}
