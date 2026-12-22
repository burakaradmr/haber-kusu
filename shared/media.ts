export type MediaKind = "image" | "video" | "audio" | "sticker" | "document";

const LABEL = /^\[(Görsel eki|Görsel|Video eki|Video mesajı|Video|Sesli mesaj|Çıkartma|Dosya eki|Dosya)\]\s*/;
const NAMES: Record<string, { kind: MediaKind; name: string }> = {
  "Görsel eki": { kind: "image", name: "Fotoğraf" },
  Görsel: { kind: "image", name: "Fotoğraf" },
  "Video eki": { kind: "video", name: "Video" },
  "Video mesajı": { kind: "video", name: "Video mesajı" },
  Video: { kind: "video", name: "Video" },
  "Sesli mesaj": { kind: "audio", name: "Sesli mesaj" },
  Çıkartma: { kind: "sticker", name: "Çıkartma" },
  "Dosya eki": { kind: "document", name: "Dosya" },
  Dosya: { kind: "document", name: "Dosya" },
};

/** "[Görsel] bak" → fotoğraf ve altındaki yazı. Düz yazıda null. */
export function mediaLabel(body: string): { kind: MediaKind; name: string; caption: string } | null {
  const found = LABEL.exec(body);
  return found ? { ...NAMES[found[1]!]!, caption: body.slice(found[0].length) } : null;
}

/** Listelerde köşeli parantezli etiket yerine okunur hali: "Fotoğraf: bak". */
export function readable(text: string): string {
  const [, before, body] = /^((?:Sen|[^:[\]]{1,80}): )?(\[[\s\S]*)$/.exec(text) ?? [];
  const label = body && mediaLabel(body);
  return label ? `${before ?? ""}${label.name}${label.caption ? `: ${label.caption}` : ""}` : text;
}
