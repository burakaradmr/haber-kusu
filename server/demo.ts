// `npm run demo`: uydurma sohbetlerle açılır, gerçek verilere ve WhatsApp'a dokunmaz.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "haber-kusu-deneme-"));
process.env.WW_DATA_DIR = folder;
// Silmek yetmez: .env dosyası sonradan okunur ve gerçek veritabanının yolunu geri getirebilir.
process.env.WW_DB_PATH = path.join(folder, "deneme.db");
process.env.WW_DEMO = "1";
process.env.WW_AI_DISABLED = "1";
await import("./start.js");
