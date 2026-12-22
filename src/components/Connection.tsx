import { useEffect, useState, type ReactNode } from "react";
import { LogOut, QrCode } from "lucide-react";
import type { WhatsAppBridgeStatus } from "../../shared/types";
import { api } from "../api";
import { Confirm, field } from "./controls";
import { btn } from "./ui";

const digits = (s: string) => s.replace(/\D/g, "").slice(0, 17);

/** Bağlantının durumu; telefon hiç bağlanmamışsa adım adım bağlama ekranı. */
export function Connection({ onConnected }: { onConnected: () => Promise<void> }) {
  const [wa, setWa] = useState<WhatsAppBridgeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [byPhone, setByPhone] = useState(false);
  const [phone, setPhone] = useState("");

  async function run(job: () => Promise<{ whatsapp: WhatsAppBridgeStatus }>) {
    setBusy(true);
    setError("");
    try {
      setWa((await job()).whatsapp);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void run(api.getWhatsAppStatus); }, []);

  const status = wa?.status;
  const connected = status === "connected";
  useEffect(() => {
    if (!status) return;
    const timer = setInterval(async () => {
      const next = await api.getWhatsAppStatus().catch(() => null);
      if (!next) return;
      setWa(next.whatsapp);
      if (next.whatsapp.status === "connected" && status !== "connected") await onConnected();
    }, connected ? 6000 : 2000);
    return () => clearInterval(timer);
  }, [status]);

  const showQr = () => run(async () => {
    // Bekleyen kod varken yenisi ancak eskisi kapanınca üretilir.
    if (status === "qr" || status === "code") await api.disconnectWhatsApp();
    return api.connectWhatsApp();
  });

  const waiting = status === "connecting";
  const problem = error || (!connected && wa?.lastError);
  const logout = (
    <Confirm
      title="WhatsApp'tan çıkış yapılsın mı?"
      text="Yeni mesajlar gelmez. Yeniden bağlamak için telefonundan kod okutman gerekir. Eklediğin sohbetler ve gelen mesajlar burada kalır."
      action="Çıkış yap"
      onConfirm={() => void run(api.logoutWhatsApp)}
    >
      <button type="button" disabled={busy} className={btn.plain}><LogOut className="size-4" /> Çıkış yap</button>
    </Confirm>
  );
  const pairing = status === "code" && wa?.pairingCode;

  return (
    <>
      {!wa ? (
        <p role="status" className="text-dim">{error ? "" : "Yükleniyor…"}</p>
      ) : connected ? (
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2.5 text-lg font-semibold"><span className="size-2.5 rounded-full bg-act" /> WhatsApp bağlı</h2>
            {wa.phoneNumber && <p className="mt-0.5 text-dim">+{wa.phoneNumber}</p>}
          </div>
          {logout}
        </section>
      ) : wa.hasSavedSession ? (
        <section>
          <h2 className="flex items-center gap-2.5 text-lg font-semibold"><span className="size-2.5 rounded-full bg-wait" /> {waiting ? "Bağlanıyor…" : "WhatsApp bağlı değil"}</h2>
          <p className="mt-1 text-ink2">Telefonun kayıtlı, yeniden kod okutman gerekmez.</p>
          <div className="mt-4 flex gap-2">
            <button type="button" disabled={busy || waiting} onClick={() => void run(() => api.connectWhatsApp())} className={btn.primary}>Yeniden bağlan</button>
            {logout}
          </div>
        </section>
      ) : (
        <section>
          <h2 className="text-lg font-semibold">WhatsApp'ını bağla</h2>
          <p className="mt-1 text-ink2">Mesajların gelmesi için bir kez yapman yeterli, bilgisayardaki WhatsApp gibi.</p>
          <div className="mt-6 flex flex-col gap-7 sm:flex-row sm:items-start sm:justify-between">
            <ol className="min-w-0 flex-1">
              <Step title="Telefonunda WhatsApp'ı aç">Bağlamak istediğin numaranın olduğu telefonda.</Step>
              <Step title="Bağlı cihazlar'a gir, Cihaz bağla'ya bas">iPhone'da Ayarlar'ın içinde, Android'de üç nokta menüsünde.</Step>
              {byPhone
                ? <Step last title="Kodu telefona yaz">Açılan ekranın altında “Bunun yerine telefon numarasıyla bağla” yazar, ona bas.</Step>
                : <Step last title="QR kodunu okut">Birkaç saniyede bağlanır.</Step>}
            </ol>
            <div className="flex w-full max-w-64 shrink-0 flex-col items-center gap-3 self-center rounded-xl border border-dashed border-line p-5 text-center sm:w-64 sm:self-start">
              {byPhone ? (
                <>
                  {pairing && <p className="select-all text-2xl font-bold tracking-[0.1em]">{pairing.replace(/(.{4})(?=.)/, "$1-")}</p>}
                  <form className="w-full space-y-2" onSubmit={(e) => { e.preventDefault(); void run(() => api.connectWhatsApp(phone)); }}>
                    <input type="tel" inputMode="numeric" autoComplete="tel" autoFocus aria-label="WhatsApp telefon numaran" value={phone} onChange={(e) => setPhone(digits(e.target.value))} placeholder="555 111 22 33" className={field} />
                    <button type="submit" disabled={busy || waiting || phone.length < 10} className={`${pairing ? btn.plain : btn.primary} w-full`}>{waiting ? "Hazırlanıyor…" : pairing ? "Yeni kod al" : "Kod al"}</button>
                  </form>
                </>
              ) : status === "qr" && wa.qrDataUrl ? (
                <>
                  <img src={wa.qrDataUrl} alt="WhatsApp bağlantı kodu" className="size-52" />
                  <button type="button" disabled={busy} onClick={() => void showQr()} className={btn.quiet}>Kodu yenile</button>
                </>
              ) : (
                <div className="flex min-h-52 flex-col items-center justify-center gap-4">
                  <QrCode className="size-12 text-line" />
                  <button type="button" disabled={busy || waiting} onClick={() => void showQr()} className={btn.primary}>{waiting ? "Hazırlanıyor…" : "QR kodu göster"}</button>
                </div>
              )}
            </div>
          </div>
          <button type="button" onClick={() => setByPhone(!byPhone)} className="mt-5 text-sm font-medium text-act underline underline-offset-4">
            {byPhone ? "QR kodla bağla" : "WhatsApp bu telefondaysa numarayla bağla"}
          </button>
          <p className="mt-6 rounded-lg bg-waitbg px-4 py-3 text-sm leading-relaxed text-wait2">
            Numara yeni açıldıysa önce bir iki hafta telefondan normal kullan. Hemen bağlarsan WhatsApp numarayı kapatabilir.
          </p>
        </section>
      )}
      {problem && <p role="alert" className="mt-4 text-sm text-wait">{problem}</p>}
    </>
  );
}

function Step({ title, last = false, children }: { title: string; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span aria-hidden className="absolute bottom-0 left-[0.4375rem] top-6 w-px bg-line" />}
      <span aria-hidden className="mt-1 size-3.75 shrink-0 rounded-full border-3 border-act" />
      <span><span className="block font-semibold">{title}</span><span className="mt-0.5 block text-sm text-dim">{children}</span></span>
    </li>
  );
}

/** Hiç bağlanmamışken hangi sayfaya basılırsa basılsın görünen ekran. */
export function GetStarted({ onConnected }: { onConnected: () => Promise<void> }) {
  return (
    <div className="h-full overflow-y-auto bg-panel">
      <div className="mx-auto max-w-2xl px-5 py-10 md:py-16">
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="mb-4 size-14" />
        <h1 className="mb-8 border-b border-line pb-5 text-2xl font-semibold">Başlayalım</h1>
        <Connection onConnected={onConnected} />
      </div>
    </div>
  );
}
