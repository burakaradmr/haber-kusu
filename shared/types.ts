export interface AppSettings {
  companyName: string;
  prefixes: string[];
  separator: string;
  caseSensitive: boolean;
  autoCreateWorkspace: boolean;
  webhookSecret: string;
  whatsappProvider: "simulator" | "webhook" | "evolution";
  evolutionBaseUrl: string;
  evolutionInstance: string;
  evolutionApiKey: string;
}

export interface CommunicationProfile {
  workspaceId: string;
  summary: string;
  tone: string;
  preferredLength: "kisa" | "orta" | "detayli";
  responseSpeed: "acil" | "normal" | "esnek";
  doList: string[];
  dontList: string[];
  manualNotes: string;
  confidence: number;
  analyzedMessageCount: number;
  updatedAt: string;
}

/** Seçim ekranında gösterilen, henüz kaydedilmemiş WhatsApp sohbeti. */
export interface WhatsAppChat {
  jid: string;
  name: string;
  kind: "person" | "group";
  lastAt: string | null;
  members?: number;
}

export interface WorkspaceSummary {
  id: string;
  whatsappGroupName: string;
  whatsappJid?: string | null;
  matchedPrefix: string;
  clientName: string;
  companyOrRole: string;
  avatarColor: string;
  status: "active" | "archived";
  unreadCount: number;
  /** "Halledildi" denen an; öncesi cevap bekliyor sayılmaz. */
  handledAt: string | null;
  important: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  openTodoCount: number;
  /** Önemli işaretlenmiş mesaj sayısı. */
  markedCount: number;
  upcomingEventCount: number;
  fileCount: number;
  profile: CommunicationProfile | null;
  createdAt: string;
}

export interface Message {
  id: string;
  workspaceId: string;
  senderName: string;
  direction: "inbound" | "outbound";
  body: string;
  aiGenerated: boolean;
  failed?: boolean;
  archived?: boolean;
  sentAt: string;
}

export interface WorkspaceFile {
  id: string;
  workspaceId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  source: "upload" | "whatsapp";
  note: string;
  createdAt: string;
  /** Dosya bir mesajla geldiyse o mesaj ve türü. */
  messageId?: string;
  kind?: import("./media").MediaKind;
  width?: number;
  height?: number;
  seconds?: number;
}

/** Bütün sohbetlerin fotoğraf ve dosyaları bir arada gösterilirken. */
export interface MediaItem extends WorkspaceFile {
  /** Altına yazılan yazı. */
  caption: string;
  mine: boolean;
}

export interface CalendarEvent {
  id: string;
  workspaceId: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string | null;
  eventType: "toplanti" | "teslim" | "hatirlatma";
  completed: boolean;
  createdAt: string;
}

export interface TodoItem {
  id: string;
  workspaceId: string;
  title: string;
  details: string;
  priority: "yuksek" | "normal" | "dusuk";
  dueDate: string | null;
  completed: boolean;
  status: TaskStatus;
  /** Bir mesajdan açıldıysa o mesaj. */
  messageId?: string;
  source: "manual" | "ai_chat";
  createdAt: string;
}

export type TaskStatus = "open" | "doing" | "done";

/** Bütün sohbetlerin yapılacakları bir arada gösterilirken. */
export interface TaskItem extends TodoItem {
  quote: { who: string; mine: boolean; text: string } | null;
}

export interface FilteredChatLog {
  id: string;
  chatName: string;
  senderName: string;
  messagePreview: string;
  matched: boolean;
  matchedPrefix: string | null;
  reason: string;
  receivedAt: string;
}

/** Kişinin mesajlarından görülen bir özellik ve dayandığı mesajlar. */
export interface Trait {
  text: string;
  /** Kendisi açıkça istemiş; değilse alışkanlık. */
  asked: boolean;
  hits: number;
  examples: { id: string; text: string }[];
}

export interface WorkspaceDetail extends WorkspaceSummary {
  /** Kişinin yazışma alışkanlıkları ve bakılan mesaj sayısı. */
  habits: { traits: Trait[]; looked: number };
  memory: MemoryItem[];
  contact: string | null;
  localModel: boolean;
  lastInboundId?: string;
  messages: Message[];
  files: WorkspaceFile[];
  events: CalendarEvent[];
  todos: TodoItem[];
}

export interface WhatsAppBridgeStatus {
  status: "disconnected" | "connecting" | "qr" | "code" | "connected" | "logged_out" | "error";
  qrDataUrl: string | null;
  pairingCode: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  lastError: string | null;
  syncedGroupCount: number;
  history?: { received: boolean; imported: number; missing: number };
  hasSavedSession: boolean;
}

export type DigestItem = {
  kind: "important" | "detail" | "task" | "file" | "chat";
  text: string;
  sources: string[];
};
export type Digest = {
  count: number;
  through: string;
  mode: "ai" | "local" | "device";
  overview?: string;
  items: DigestItem[];
};

export interface MemoryItem {
  messageId: string;
  kind: "decision" | "change" | "request" | "promise" | "preference" | "note";
  state: "suggested" | "pinned" | "closed";
}

/** Kim yazınca telefona haber verileceği. */
export interface PushRule {
  key: string;
  kind: "star" | "news" | "folder" | "rest";
  name: string;
  on: boolean;
}
export interface PushState {
  /** Tarayıcının bildirime yazılırken istediği açık anahtar. */
  key: string;
  rules: PushRule[];
  /** Bildirimin çalıştığı https adresi. */
  secureUrl: string | null;
}
