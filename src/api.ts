import type { CompanyDetail, CompanyInput, CompanySummary, Rank, Waiting } from "../shared/company";
import type {
  AppSettings,
  CalendarEvent,
  CommunicationProfile,
  FilteredChatLog,
  MediaItem,
  PushState,
  TaskItem,
  TaskStatus,
  Message,
  TodoItem,
  WhatsAppBridgeStatus,
  WhatsAppChat,
  WorkspaceDetail,
  WorkspaceFile,
  WorkspaceSummary,
} from "../shared/types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `İstek başarısız (${res.status})`);
  }
  return data as T;
}

export const api = {
  companies: () => req<{ companies: CompanySummary[]; queue: Waiting[]; order: Rank[] }>("/api/companies"),
  saveOrder: (keys: string[]) => req<{ order: Rank[] }>("/api/order", { method: "PUT", body: JSON.stringify({ keys }) }),
  company: (id: string) => req<{ company: CompanyDetail }>(`/api/companies/${id}`),
  saveCompany: (input: CompanyInput, id?: string) =>
    req<{ company: CompanyDetail }>(id ? `/api/companies/${id}` : "/api/companies", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(input),
    }),
  push: () => req<PushState>("/api/push"),
  pushDevice: (device: PushSubscriptionJSON & { origin: string }) => req<{ ok: true }>("/api/push/device", { method: "PUT", body: JSON.stringify(device) }),
  pushForget: (endpoint: string) => req<{ removed: number }>("/api/push/device", { method: "DELETE", body: JSON.stringify({ endpoint }) }),
  pushRule: (key: string, on: boolean) => req<PushState>("/api/push/rules", { method: "PUT", body: JSON.stringify({ key, on }) }),
  pushTest: (endpoint: string) => req<{ ok: true }>("/api/push/test", { method: "POST", body: JSON.stringify({ endpoint }) }),
  media: () => req<{ files: MediaItem[] }>("/api/media"),
  whatsappChats: () => req<{ chats: WhatsAppChat[] }>("/api/whatsapp/chats"),
  followChat: (jid: string) =>
    req<{ workspaceId: string }>("/api/whatsapp/chats/follow", { method: "POST", body: JSON.stringify({ jid }) }),
  deleteCompany: (id: string) => req<{ deleted: boolean }>(`/api/companies/${id}`, { method: "DELETE" }),
  memory: (id:string,message:string,state:string)=>req(`/api/workspaces/${id}/memory/${message}`,{method:"PUT",body:JSON.stringify({state})}),
  handled: (id: string, until: string) =>
    req<{ ok: true }>(`/api/workspaces/${id}/handled`, { method: "PUT", body: JSON.stringify({ until }) }),
  star: (id: string, important: boolean) =>
    req<{ ok: true }>(`/api/workspaces/${id}/important`, { method: "PUT", body: JSON.stringify({ important }) }),
  /** "new": yeni klasör, null: klasörden çıkar. */
  moveChat: (id: string, folder: string | null) =>
    req<{ folder: string | null }>(`/api/workspaces/${id}/folder`, { method: "PUT", body: JSON.stringify({ folder }) }),
  /** Boş ad, WhatsApp'taki ada döndürür. */
  label: (id: string, name: string, role?: string) =>
    req<{ ok: true }>(`/api/workspaces/${id}/label`, { method: "PUT", body: JSON.stringify({ name, role }) }),
  contact: (id:string,contact:string|null)=>req(`/api/workspaces/${id}/contact`,{method:"PUT",body:JSON.stringify({contact})}),
  activity: (id:string)=>req<{count:number;unread:number;files:number}>(`/api/workspaces/${id}/activity`),
  history: (id:string)=>req<{note:string}>(`/api/workspaces/${id}/history`,{method:"POST"}),
  archive: (id:string,data:FormData)=>req<{count:number}>(`/api/workspaces/${id}/archive`,{method:"POST",body:data}),
  archiveDigest: (id:string)=>req<import("../shared/types").Digest>(`/api/workspaces/${id}/archive/digest`,{method:"POST"}),
  digest: (id: string) => req<import("../shared/types").Digest>(`/api/workspaces/${id}/digest`, { method: "POST" }),
  markRead: (id: string, through: string) => req(`/api/workspaces/${id}/read`, { method: "POST", body: JSON.stringify({ through }) }),
  listWorkspaces: () =>
    req<{ workspaces: WorkspaceSummary[]; settings: AppSettings; ignoredCount: number }>("/api/workspaces"),

  getWorkspace: (id: string) =>
    req<{ workspace: WorkspaceDetail }>(`/api/workspaces/${id}`),

  createWorkspace: (payload: { clientName: string; prefix?: string; companyOrRole?: string }) =>
    req<{ workspace: WorkspaceDetail }>("/api/workspaces", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  deleteWorkspace: (id: string) =>
    req<{ deleted: boolean }>(`/api/workspaces/${id}`, { method: "DELETE" }),

  sendMessage: (
    workspaceId: string,
    payload: { body: string; direction?: "inbound" | "outbound"; senderName?: string; aiGenerated?: boolean }
  ) =>
    req<{ message: Message; whatsappSent?: boolean; whatsappWarning?: string }>(
      `/api/workspaces/${workspaceId}/messages`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  generateDraft: (workspaceId: string, instruction?: string) =>
    req<{ draft: string; appliedContext: string; usedModel: string }>(
      `/api/workspaces/${workspaceId}/ai/draft`,
      { method: "POST", body: JSON.stringify({ instruction: instruction || "" }) }
    ),

  updateProfile: (workspaceId: string, payload: Partial<CommunicationProfile>) =>
    req<{ profile: CommunicationProfile }>(`/api/workspaces/${workspaceId}/profile`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  addTodo: (
    workspaceId: string,
    payload: { title: string; details?: string; priority?: TodoItem["priority"]; dueDate?: string | null; messageId?: string }
  ) =>
    req<{ todo: TodoItem }>(`/api/workspaces/${workspaceId}/todos`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  extractTodos: (workspaceId: string) =>
    req<{ created: TodoItem[]; usedModel: string }>(`/api/workspaces/${workspaceId}/todos/extract`, {
      method: "POST",
    }),

  tasks: () => req<{ tasks: TaskItem[] }>("/api/todos"),
  saveTask: (id: string, change: { status?: TaskStatus; title?: string; priority?: TodoItem["priority"]; dueDate?: string | null }) =>
    req<{ ok: boolean }>(`/api/todos/${id}`, { method: "PATCH", body: JSON.stringify(change) }),

  deleteTodo: (todoId: string) =>
    req<{ deleted: boolean }>(`/api/todos/${todoId}`, { method: "DELETE" }),

  addEvent: (
    workspaceId: string,
    payload: { title: string; description?: string; startsAt: string; eventType?: "toplanti" | "teslim" | "hatirlatma" }
  ) =>
    req<{ event: CalendarEvent }>(`/api/workspaces/${workspaceId}/events`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  toggleEvent: (eventId: string, completed: boolean) =>
    req<{ ok: boolean }>(`/api/events/${eventId}`, {
      method: "PATCH",
      body: JSON.stringify({ completed }),
    }),

  deleteEvent: (eventId: string) =>
    req<{ deleted: boolean }>(`/api/events/${eventId}`, { method: "DELETE" }),

  uploadFile: (workspaceId: string, file: File, note: string) => {
    const fd = new FormData();
    fd.append("file", file);
    if (note.trim()) fd.append("note", note.trim());
    return req<{ file: WorkspaceFile }>(`/api/workspaces/${workspaceId}/files`, {
      method: "POST",
      body: fd,
    });
  },

  deleteFile: (fileId: string) =>
    req<{ deleted: boolean }>(`/api/files/${fileId}`, { method: "DELETE" }),

  getSettings: () =>
    req<{ settings: AppSettings; filteredLogs: FilteredChatLog[] }>("/api/settings"),

  updateSettings: (payload: Partial<AppSettings>) =>
    req<{ settings: AppSettings }>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  ingestWhatsApp: (payload: { chatName: string; senderName: string; body: string; autoProfile?: boolean }) =>
    req<{
      accepted: boolean;
      filtered: boolean;
      createdWorkspace?: boolean;
      workspaceId?: string;
      reason?: string;
      log: FilteredChatLog;
    }>("/api/whatsapp/ingest", { method: "POST", body: JSON.stringify(payload) }),

  getWhatsAppStatus: () => req<{ whatsapp: WhatsAppBridgeStatus }>("/api/whatsapp/status"),
  connectWhatsApp: (phone?: string) =>
    req<{ whatsapp: WhatsAppBridgeStatus }>("/api/whatsapp/connect", {
      method: "POST",
      ...(phone ? { body: JSON.stringify({ phone }) } : {}),
    }),
  disconnectWhatsApp: () => req<{ whatsapp: WhatsAppBridgeStatus }>("/api/whatsapp/disconnect", { method: "POST" }),
  logoutWhatsApp: () => req<{ whatsapp: WhatsAppBridgeStatus }>("/api/whatsapp/logout", { method: "POST" }),
};
