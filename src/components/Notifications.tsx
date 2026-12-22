import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import type { PushRule, PushState } from "../../shared/types";
import { api } from "../api";
import { deviceState, test, turnOff, turnOn, type Device } from "../push";
import { CheckField } from "./controls";
import { btn } from "./ui";

const RULE: Record<PushRule["kind"], (name: string) => [string, string?]> = {
  star: () => ["Yıldızlı kişiler ve gruplar"],
  news: () => ["Önemli haber olabilecek mesajlar", "Kimden gelirse gelsin. Vefat, kaza, hastane, iptal gibi."],
  folder: (name) => [`${name} klasörü`],
  rest: () => ["Diğer herkes"],
};

/** Bu telefona ya da bilgisayara haber verme ve kimin haber verdireceği. */
export function Notifications() {
  const [push, setPush] = useState<PushState | null>(null);
  const [device, setDevice] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    api.push().then(setPush, (e: Error) => setNote({ text: e.message, bad: true }));
    // Ayarlardan izin verip dönünce ekran kendini düzeltsin.
    const look = () => void deviceState().then(setDevice, () => setDevice("unsupported"));
    look();
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, []);

  async function run(job: () => Promise<Device | void>, done = "") {
    setBusy(true);
    setNote(null);
    try {
      const next = await job();
      if (next) setDevice(next);
      if (done) setNote({ text: done });
    } catch (err) {
      setNote({ text: (err as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }
  const choose = (rule: PushRule, on: boolean) => {
    setPush((p) => p && { ...p, rules: p.rules.map((r) => r.key === rule.key ? { ...r, on } : r) });
    void run(async () => {
      try { setPush(await api.pushRule(rule.key, on)); }
      catch (err) { setPush(await api.push().catch(() => push)); throw err; }
    });
  };

  if (!push || !device) return note && <p role="alert" className="mt-8 border-t border-line pt-6 text-sm text-bad">{note.text}</p>;
  return (
    <section className="mt-8 border-t border-line pt-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-lg font-semibold">Bildirimler</h2>
          <p className="mt-0.5 text-ink2">{device === "on" ? "Bu cihazda açık." : "Önemli biri yazınca bu cihaza haber verelim."}</p>
        </div>
        {device === "off" && <button type="button" disabled={busy} onClick={() => void run(() => turnOn(push.key))} className={btn.primary}><BellRing className="size-4" /> Bildirimleri aç</button>}
        {device === "on" && (
          <div className="flex gap-1.5">
            <button type="button" disabled={busy} onClick={() => void run(test, "Gönderildi, birkaç saniyede gelir.")} className={btn.plain}>Dene</button>
            <button type="button" disabled={busy} onClick={() => void run(turnOff)} className={btn.quiet}>Kapat</button>
          </div>
        )}
      </div>

      {device === "insecure" && (
        <Hint>
          Bu adresten bildirim gelmez.{" "}
          {push.secureUrl ? <a href={`${push.secureUrl}/?view=settings`} className="font-semibold underline underline-offset-2">Güvenli adresi aç</a> : "Uygulamayı https ile başlayan adresinden açman gerekir."}
        </Hint>
      )}
      {device === "install" && (
        <Hint>
          iPhone'da önce uygulamayı ana ekrana eklemen gerekir:
          <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
            <li>Safari'de Paylaş düğmesine bas.</li>
            <li>Ana Ekrana Ekle'yi seç.</li>
            <li>Uygulamayı ana ekrandan aç, Ayarlar'a dön.</li>
          </ol>
        </Hint>
      )}
      {device === "denied" && <Hint>Bildirimlere izin verilmemiş. Telefonunun veya tarayıcının ayarlarından bu uygulamaya bildirim izni ver, sonra buraya dön.</Hint>}
      {device === "unsupported" && <Hint>Bu tarayıcı bildirim desteklemiyor. Chrome, Edge, Firefox veya Safari'nin güncel sürümüyle aç.</Hint>}
      {note && <p role={note.bad ? "alert" : "status"} className={`mt-3 text-sm ${note.bad ? "text-bad" : "text-dim"}`}>{note.text}</p>}

      <h3 className="mt-5 text-sm font-semibold">Kim yazınca haber verelim?</h3>
      <div className="mt-3 space-y-3">
        {push.rules.map((r) => {
          const [text, more] = RULE[r.kind](r.name);
          return <CheckField key={r.key} checked={r.on} onChange={(on) => choose(r, on)}>{text}{more && <span className="mt-0.5 block text-dim">{more}</span>}</CheckField>;
        })}
      </div>
    </section>
  );
}

const Hint = ({ children }: { children: React.ReactNode }) => <div className="mt-4 rounded-lg bg-waitbg px-4 py-3 text-sm leading-relaxed text-wait2">{children}</div>;
