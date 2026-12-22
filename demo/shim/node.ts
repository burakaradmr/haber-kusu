// node:fs, node:path ve node:crypto yerine. Disk yoktur; eklenen dosyalar sayfanın belleğinde durur.
const nothing = () => undefined;
const missing = () => { throw new Error("Deneme sürümünde disk yok."); };
export const [mkdirSync, rmSync, unlinkSync, writeFileSync, copyFileSync] = [nothing, nothing, nothing, nothing, nothing];
export const [readFileSync, statfsSync] = [missing, missing];
export const existsSync = () => false;

export const sep = "/";
export const join = (...parts: string[]) => parts.join("/").replace(/\/+/g, "/");
export const resolve = (...parts: string[]) => join(...parts.slice(Math.max(0, parts.findLastIndex((p) => p.startsWith("/")))));
export const basename = (p: string) => p.split("/").at(-1)!;
export const dirname = (p: string) => p.split("/").slice(0, -1).join("/") || "/";

const hex = (bytes: Uint8Array) => ({ toString: () => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("") });
export const randomBytes = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
export const timingSafeEqual = () => false;
/** Yalnız aynı satırı tanımak için; güvenlik amacıyla kullanılmaz. */
export const createHash = () => {
  let [a, b] = [0x811c9dc5, 0x1000193];
  const hash = {
    update(s: string) { for (const c of s) { a = Math.imul(a ^ c.codePointAt(0)!, 0x01000193) >>> 0; b = Math.imul(b + c.codePointAt(0)!, 0x85ebca6b) >>> 0; } return hash; },
    digest: () => a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0"),
  };
  return hash;
};
export default { mkdirSync, rmSync, unlinkSync, writeFileSync, copyFileSync, readFileSync, statfsSync, existsSync, sep, join, resolve, basename, dirname, randomBytes, timingSafeEqual, createHash };
