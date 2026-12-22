/** Deneme sayfası telefona bildirim gönderemez; nasıl göründüğü sayfanın içinde gösterilir. */
export type Device = "on" | "off" | "denied" | "insecure" | "install" | "unsupported";
export const deviceState = async (): Promise<Device> => "off";
export async function turnOn(): Promise<Device> { throw new Error("Deneme sürümünde telefona bildirim gelmez. Kurulu uygulamada bu düğme telefonunu bağlar."); }
export const turnOff = async (): Promise<Device> => "off";
export const test = async () => {};
export const clearNotice = async () => {};
export const keepDevice = () => {};
