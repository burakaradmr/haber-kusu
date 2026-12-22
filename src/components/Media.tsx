import { useRef, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { ChevronLeft, ChevronRight, Download, FileText, Pause, Play, X } from "lucide-react";
import type { WorkspaceFile } from "../../shared/types";
import { mediaLabel } from "../../shared/media";
import { fileUrl } from "../file-url";
import { btn } from "./ui";

export const view = (f: WorkspaceFile) => fileUrl(f.id, "view");
/** Bağlantı özellikleri: tarayıcı dosyayı açmak yerine kendi adıyla indirir. */
export const download = (f: WorkspaceFile) => ({ href: fileUrl(f.id, "download"), download: f.originalName });
export const isVideo = (f: WorkspaceFile) => f.mimeType.startsWith("video/");
export const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: n < 10 * 1024 * 1024 ? 1 : 0 })} MB`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Sohbetteki mesajın içeriği: fotoğraf, video, ses, çıkartma, dosya ya da düz yazı. */
export function MessageBody({ body, file }: { body: string; file?: WorkspaceFile }) {
  const label = mediaLabel(body);
  const text = (t: string) => <p className="whitespace-pre-wrap break-words">{t}</p>;
  if (!label) return text(body);
  if (!file) return (
    <>
      <p className="italic text-dim">{label.name} burada yok, WhatsApp'tan bak</p>
      {label.caption && text(label.caption)}
    </>
  );
  return (
    <>
      {file.kind === "image" ? <Photo file={file} caption={label.caption} />
        : file.kind === "sticker" ? <img src={view(file)} alt="Çıkartma" className="size-36 object-contain" />
        : file.kind === "video" ? <video src={view(file)} controls preload="metadata" className="my-1 max-h-96 w-80 max-w-full rounded-md bg-black" style={ratio(file)} />
        : file.kind === "audio" ? <Voice file={file} />
        : (
          <a {...download(file)} className="my-1 flex items-center gap-3 rounded-md bg-ink/5 px-3 py-2.5 hover:bg-ink/10">
            <FileText className="size-6 shrink-0 text-dim" />
            <span className="min-w-0">
              <span className="block break-words text-sm font-medium">{file.originalName}</span>
              <span className="block text-xs text-dim">{size(file.sizeBytes)}, indirmek için bas</span>
            </span>
          </a>
        )}
      {label.caption && file.kind !== "document" && text(label.caption)}
    </>
  );
}

/** Yer baştan ayrılır; resim inince sohbet zıplamaz. */
const ratio = (f: WorkspaceFile) => (f.width && f.height ? { aspectRatio: `${f.width} / ${f.height}` } : undefined);

function Photo({ file, caption }: { file: WorkspaceFile; caption: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Fotoğrafı büyüt" className="my-1 block max-w-full cursor-zoom-in overflow-hidden rounded-md">
        <img src={view(file)} alt={caption || "Fotoğraf"} className="max-h-80 w-72 max-w-full bg-ink/5 object-cover" style={ratio(file)} />
      </button>
      {open && <Viewer file={file} title="Fotoğraf" caption={caption} onClose={() => setOpen(false)} />}
    </>
  );
}

const onDark = `${btn.icon} text-white hover:bg-white/15 hover:text-white disabled:opacity-25`;

/** Fotoğraf veya videoyu ekranı kaplayarak gösterir. */
export function Viewer({ file, title, caption, showTitle, onClose, onPrev, onNext, children }: {
  file: WorkspaceFile;
  title: string;
  caption?: string;
  showTitle?: boolean;
  onClose: () => void;
  /** Biri verilirse oklar görünür; o yönde başka yoksa null. */
  onPrev?: (() => void) | null;
  onNext?: (() => void) | null;
  children?: ReactNode;
}) {
  const arrows = onPrev !== undefined || onNext !== undefined;
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="veil fixed inset-0 z-50 bg-black" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-0 z-50 flex flex-col text-white outline-none"
          onKeyDown={(e) => {
            // Videonun kendi ileri geri tuşları çalışmaya devam etsin.
            if ((e.target as HTMLElement).tagName === "VIDEO") return;
            if (e.key === "ArrowLeft") onPrev?.();
            if (e.key === "ArrowRight") onNext?.();
          }}>
          <div className="flex items-center gap-1 p-3">
            <Dialog.Title className={showTitle ? "min-w-0 flex-1 truncate pl-1 text-sm" : "sr-only"}>{title}</Dialog.Title>
            {!showTitle && <span className="flex-1" />}
            <a {...download(file)} aria-label="İndir" title="İndir" className={onDark}><Download className="size-5" /></a>
            <Dialog.Close aria-label="Kapat" title="Kapat" className={onDark}><X className="size-5" /></Dialog.Close>
          </div>
          <div className="flex min-h-0 flex-1 cursor-zoom-out items-center justify-center px-4" onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === "IMG") onClose(); }}>
            {isVideo(file)
              ? <video key={file.id} src={view(file)} controls autoPlay playsInline className="max-h-full max-w-full cursor-auto" />
              : <img key={file.id} src={view(file)} alt={caption || "Fotoğraf"} className="max-h-full max-w-full object-contain" />}
          </div>
          <div className="flex min-h-13 items-center gap-2 p-3">
            {arrows && <button type="button" onClick={() => onPrev?.()} disabled={!onPrev} aria-label="Önceki" className={onDark}><ChevronLeft className="size-6" /></button>}
            <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center text-sm">
              {caption && <p className="line-clamp-3 max-w-prose break-words">{caption}</p>}
              {children}
            </div>
            {arrows && <button type="button" onClick={() => onNext?.()} disabled={!onNext} aria-label="Sonraki" className={onDark}><ChevronRight className="size-6" /></button>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Voice({ file }: { file: WorkspaceFile }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(file.seconds ?? 0);
  const [broken, setBroken] = useState(false);
  if (broken) return <a {...download(file)} className="underline underline-offset-2">Sesli mesaj burada açılmadı, indir</a>;
  return (
    <div className="my-1 flex w-64 max-w-full items-center gap-2.5">
      <button type="button" aria-label={playing ? "Durdur" : "Sesli mesajı dinle"} className="flex size-10 shrink-0 items-center justify-center rounded-full bg-act text-onact hover:bg-act2"
        onClick={() => { const a = audio.current!; if (playing) a.pause(); else void a.play().catch(() => setBroken(true)); }}>
        {playing ? <Pause className="size-4.5 fill-current" /> : <Play className="ml-0.5 size-4.5 fill-current" />}
      </button>
      <input type="range" aria-label="Konum" min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} className="h-1 min-w-0 flex-1 accent-act"
        onChange={(e) => { const t = Number(e.target.value); audio.current!.currentTime = t; setAt(t); }} />
      <span className="w-9 text-right text-xs tabular-nums text-dim">{clock(playing || at ? at : length)}</span>
      <audio ref={audio} src={view(file)} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setAt(0)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration); }} />
    </div>
  );
}
