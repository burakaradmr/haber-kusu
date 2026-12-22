import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "./vite.config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url)).replaceAll("\\", "/");

/** Sunucuya bağlı üç dosyanın yerine tarayıcıda çalışan halleri geçer; gerisi uygulamanın kendi kodudur. */
const swap = new Map([
  ["server/whatsapp.ts", "demo/shim/whatsapp.ts"],
  ["src/push.ts", "demo/push.ts"],
  ["src/file-url.ts", "demo/file-url.ts"],
].map(([from, to]) => [at(from!), at(to!)]));
const demo: Plugin = {
  name: "deneme",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer || !source.startsWith(".")) return null;
    const found = await this.resolve(source, importer, { ...options, skipSelf: true });
    return found && swap.get(found.id.replaceAll("\\", "/"));
  },
  // Ortam, içe aktarılan her modülden önce hazır olmalı.
  transformIndexHtml: { order: "pre", handler: (html) => html.replace("/src/main.tsx", "/demo/main.tsx").replace("<title>", `<script>${fs.readFileSync(at("demo/shim/process.js"), "utf8")}</script>\n    <title>`) },
};

export default mergeConfig(base, defineConfig({
  // GitHub Pages alt klasörde yayınlar; göreli adres ikisinde de çalışır.
  base: "./",
  plugins: [demo],
  resolve: {
    alias: [
      ...["node:fs", "node:path", "node:crypto", "node:os"].map((find) => ({ find, replacement: at("demo/shim/node.ts") })),
      { find: "node:sqlite", replacement: at("demo/shim/sqlite.ts") },
      { find: "express", replacement: at("demo/shim/express.ts") },
      { find: "multer", replacement: at("demo/shim/multer.ts") },
      { find: "web-push", replacement: at("demo/shim/packages.ts") },
      { find: "@whiskeysockets/baileys", replacement: at("demo/shim/packages.ts") },
    ],
  },
  build: { outDir: "dist/demo", target: "es2022" },
}));
