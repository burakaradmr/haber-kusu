import { api } from "./api";

/** Bu cihazın bildirim durumu; "install" iPhone'da önce ana ekrana eklemek gerektiğini söyler. */
export type Device = "on" | "off" | "denied" | "insecure" | "install" | "unsupported";

const iphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const register = () => navigator.serviceWorker.register("/sw.js");
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null;

export async function deviceState(): Promise<Device> {
  if (!isSecureContext) return "insecure";
  if (iphone() && !installed()) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return Notification.permission === "granted" && (await current()) ? "on" : "off";
}

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (sub: PushSubscription, key: string) => {
  const has = sub.options.applicationServerKey;
  return !has || new Uint8Array(has).join() === bytes(key).join();
};

async function subscribe(key: string): Promise<void> {
  const reg = await register();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub, key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await api.pushDevice({ ...sub.toJSON(), origin: location.origin });
}

/** Yalnız düğmeye basınca çağrılır; tarayıcılar izni ancak o zaman sorar. */
export async function turnOn(key: string): Promise<Device> {
  if (await Notification.requestPermission() !== "granted") return deviceState();
  try {
    await subscribe(key);
  } catch (err) {
    if ((err as Error).name === "AbortError") throw new Error("Tarayıcının bildirim servisine ulaşılamadı. Android'de Google Play Hizmetleri'nin kurulu ve açık olması gerekir.");
    throw err;
  }
  return "on";
}

export async function turnOff(): Promise<Device> {
  const sub = await current();
  if (sub) {
    await api.pushForget(sub.endpoint);
    await sub.unsubscribe();
  }
  return "off";
}

export async function test(): Promise<void> {
  const sub = await current();
  if (sub) await api.pushTest(sub.endpoint);
}

/** Sohbet açılınca telefonda bekleyen bildirimi kalkar. */
export async function clearNotice(chat: string): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  for (const n of (await reg?.getNotifications?.({ tag: chat })) ?? []) n.close();
}

/** Telefon adresi kendiliğinden değiştirebilir (özellikle iPhone); uygulama öne geldikçe sunucudaki tazelenir. */
export function keepDevice(): void {
  const check = async () => {
    if (document.hidden || await deviceState() !== "on") return;
    await subscribe((await api.push()).key);
  };
  const quietly = () => void check().catch(() => {});
  addEventListener("visibilitychange", quietly);
  quietly();
}
