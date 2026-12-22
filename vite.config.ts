import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 3421,
    proxy: {
      "/api": "http://127.0.0.1:3420",
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});
