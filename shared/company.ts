export type ChatKind = "person" | "group";

export interface CompanyChat {
  workspaceId: string;
  name: string;
  role: string;
  kind: ChatKind;
  avatarColor: string;
}

/** Bir mesaja dayanan her satır asıl metni, kişiyi ve sohbeti taşır. */
export interface Source {
  messageId: string;
  workspaceId: string;
  who: string;
  role: string;
  /** Mesaj bir gruptan geldiyse grubun adı. */
  group?: string;
  text: string;
  sentAt: string;
}

export interface Conflict {
  topic: string;
  sides: (Source & { day: string })[];
}

/** Cevaplanmamış sohbet: kendisi önemli haberdir, yoksa en yeni mesajdır. `sentAt` her durumda en yeni mesajın zamanıdır. */
export type Waiting = Source & {
  /** Önemli haberin, yoksa cevaplanmayan ilk mesajın zamanı. */
  since: string;
  /** Birlikte gösterilen en çok dört mesaj, eskiden yeniye. */
  others: { id: string; who: string; text: string }[];
  /** Gösterilmeyen mesaj sayısı. */
  more: number;
  /** Sohbet yıldızlı. */
  important: boolean;
  /** Mesajlardan biri önemli bir habere benziyor. */
  news: boolean;
  /** Kullanıcının önemli işaretlediği mesajlar. */
  marked: string[];
  /** Kullanıcının bu kişi için notu, yoksa mesajlarından görülen alışkanlık. */
  tip: string;
  folder?: { id: string; name: string };
};

export interface CompanyBrief {
  /** Son cevabımızdan sonra mesaj gelen sohbetler, en yeni önce. */
  waiting: Waiting[];
  conflicts: Conflict[];
  news: Source[];
  promises: Source[];
}

export interface StreamItem extends Source {
  mine: boolean;
}

/** Cevap bekleyenlerin sırasındaki bir basamak. */
export interface Rank {
  key: string;
  kind: "news" | "star" | "folder" | "rest";
  id?: string;
  name: string;
  group?: boolean;
}

export interface CompanySummary {
  id: string;
  name: string;
  chats: CompanyChat[];
  waiting: number;
  conflicts: number;
  oldestWaitingAt: string | null;
  lastWaitingAt: string | null;
}

export interface CompanyDetail extends CompanySummary {
  brief: CompanyBrief;
  stream: StreamItem[];
}

export interface CompanyInput {
  name: string;
  chats: { workspaceId: string; role: string; kind: ChatKind }[];
}
