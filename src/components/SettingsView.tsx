import { ArrowLeft } from "lucide-react";
import { Connection } from "./Connection";
import { Notifications } from "./Notifications";
import { TestTools } from "./TestTools";
import { useDark } from "../theme";
import { CheckField } from "./controls";
import { btn } from "./ui";

interface Props {
  onBack: () => void;
  onOpenChat: (id: string) => void;
  onSaved: () => Promise<void>;
}

export function SettingsView({ onBack, onSaved, onOpenChat }: Props) {
  const [dark, toggleDark] = useDark();
  return (
    <div className="flex h-full flex-col bg-panel">
      <header className="flex min-h-15 shrink-0 items-center gap-2 border-b border-line px-4 md:px-6">
        <button onClick={onBack} aria-label="Listeye dön" className={`${btn.icon} -ml-2 md:hidden`}><ArrowLeft className="size-5" /></button>
        <h1 className="text-lg font-semibold">Ayarlar</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-4 py-6 md:px-6">
          <Connection onConnected={onSaved} />
          <Notifications />
          <div className="mt-8 border-t border-line pt-4 md:hidden"><CheckField checked={dark} onChange={toggleDark}>Koyu görünüm</CheckField></div>
          <p className="mt-8 border-t border-line pt-4 text-sm leading-relaxed text-dim">
            Yazıştığın kişilerin ve eklediğin grupların mesajları kaydedilir. İstemediğin kişiye sağ tıklayıp (telefonda basılı tutup) “Takip etme” diyebilirsin. Buradan yazdığın cevaplar karşı tarafa WhatsApp'tan gerçekten gider.
          </p>
          {/* Yalnız geliştirirken: WhatsApp olmadan mesaj taklidi. */}
          {import.meta.env.DEV && <TestTools onChanged={onSaved} onOpenChat={onOpenChat} />}
        </div>
      </div>
    </div>
  );
}
