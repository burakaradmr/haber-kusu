import http from "node:http";
import { app, APP_VERSION } from "./index.js";
import { fromThisComputer } from "./local-only.js";
import { whatsappBridge } from "./whatsapp.js";

const PORT = Number(process.env.PORT || 3420);
// Giriş şifresi olmadığı için uygulama yalnız çalıştığı bilgisayardan açılır.
const HOST = process.env.HOST || "127.0.0.1";
const local = HOST === "127.0.0.1";

http.createServer((req, res) => {
  if (local && !fromThisComputer(req.headers)) return void res.writeHead(403).end();
  app(req, res);
}).listen(PORT, HOST, () => {
  console.log(`Haber Kuşu v${APP_VERSION} hazır: http://${local ? "localhost" : HOST}:${PORT}`);
  whatsappBridge.autoConnectIfSaved();
});
