import fs from "node:fs";
import path from "node:path";

// Proje kökündeki .env dosyasını (varsa) süreç ortamına yükler.
// Mevcut ortam değişkenleri ezilmez; bağımlılık gerektirmez.
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // Bozuk veya okunamayan .env dosyası uygulamayı başlatmayı engellemesin
  }
}