// Deneme sayfası: sunucunun kendisi bu sekmede, uydurma verilerle çalışır. Hiçbir şey dışarı gönderilmez.
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import "../src/index.css";
import { app } from "../server/index";
import { seedSample } from "../server/sample";
import type { Notice } from "../server/push";
import { handle } from "./shim/express";
import App from "../src/App";
import { play } from "./story";

const network = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("/api/")) return network(input, init);
  const body = init?.body instanceof FormData ? init.body : init?.body ? JSON.parse(String(init.body)) : undefined;
  const res = await handle(app as never, init?.method ?? "GET", url, body);
  return new Response(JSON.stringify(res.body), { status: res.status, headers: { "Content-Type": "application/json" } });
};
seedSample();

/** Telefona gelecek bildirimin sayfadaki hali. */
function Notices() {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => play(setNotice), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 12_000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice) return null;
  const open = () => {
    const route = { view: "workspace", id: notice.tag };
    history.pushState(route, "");
    dispatchEvent(new PopStateEvent("popstate", { state: route }));
    setNotice(null);
  };
  return (
    <div role="status" className="pop fixed inset-x-3 top-12 z-[80] flex items-start gap-3 rounded-xl border border-line bg-panel p-3 shadow-[0_12px_32px_-8px_rgb(18_24_29/0.35)] sm:left-auto sm:right-4 sm:w-88">
      <button type="button" onClick={open} className="flex min-w-0 flex-1 items-start gap-3 text-left text-ink">
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="size-10 shrink-0" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{notice.title}</span>
          <span className="block text-sm text-ink2">{notice.body}</span>
          <span className="mt-1 block text-xs text-dim">Yıldızlı kişi yazınca telefonuna böyle gelir</span>
        </span>
      </button>
      <button type="button" onClick={() => setNotice(null)} aria-label="Kapat" className="flex size-8 shrink-0 items-center justify-center rounded-md text-dim hover:bg-sub"><X className="size-4" /></button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="flex h-dvh flex-col">
      <p className="flex shrink-0 items-center justify-center gap-x-3 bg-[#01013f] px-3 py-1.5 text-center text-[0.8125rem] text-white">
        <span>WhatsApp son yazanı, Haber Kuşu önemli olanı öne alır. Kişiler uydurma.</span>
        <button type="button" onClick={() => location.reload()} className="shrink-0 font-semibold underline underline-offset-2">Baştan başlat</button>
      </p>
      <div className="min-h-0 flex-1 [&>div]:h-full"><App /></div>
    </div>
    <Notices />
  </StrictMode>
);
