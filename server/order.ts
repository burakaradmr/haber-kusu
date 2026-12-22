import { Router } from "express";
import { z } from "zod";
import type { Rank } from "../shared/company.js";
import { inFolder } from "../shared/names.js";
import { db } from "./db.js";

// Kullanıcının sırası sunucuda durur: telefon ve bilgisayar aynı sırayı görür.
db.exec("CREATE TABLE IF NOT EXISTS waiting_order (key TEXT PRIMARY KEY, sort INTEGER NOT NULL)");

/** Kaydedilen sıra; sonradan eklenen yıldızlı veya klasör kendi türünün ardına, türünün ilkiyse üste veya "Diğerleri"nden öne girer. */
export function waitingOrder(): Rank[] {
  const stars = db.prepare(`SELECT w.id, w.client_name, w.whatsapp_jid, co.name AS folder FROM workspaces w
    LEFT JOIN company_chats c ON c.workspace_id = w.id LEFT JOIN companies co ON co.id = c.company_id
    WHERE w.important = 1 ORDER BY w.created_at, w.rowid`).all()
    .map<Rank>((w) => ({
      key: `star:${w.id}`, kind: "star", id: String(w.id), group: String(w.whatsapp_jid ?? "").endsWith("@g.us"),
      name: inFolder(String(w.client_name), w.folder ? String(w.folder) : undefined),
    }));
  const folders = db.prepare("SELECT id, name FROM companies ORDER BY created_at, rowid").all()
    .map<Rank>((c) => ({ key: `folder:${c.id}`, kind: "folder", id: String(c.id), name: String(c.name) }));
  const all: Rank[] = [{ key: "news", kind: "news", name: "Önemli mesajlar" }, ...stars, ...folders, { key: "rest", kind: "rest", name: "Diğerleri" }];
  const saved = db.prepare("SELECT key FROM waiting_order ORDER BY sort").all().map((r) => String(r.key));
  const order = saved.flatMap((key) => all.filter((r) => r.key === key));
  if (!order.length) return all;
  for (const r of all) {
    if (order.includes(r)) continue;
    const kinds = order.map((o) => o.kind);
    const same = kinds.lastIndexOf(r.kind);
    const at = same >= 0 ? same + 1 : r.kind === "star" ? Number(kinds[0] === "news") : r.kind === "folder" && kinds.includes("rest") ? kinds.indexOf("rest") : kinds.length;
    order.splice(at, 0, r);
  }
  return order;
}

export const orderRoutes = Router();
orderRoutes.put("/", (req, res) => {
  const parsed = z.object({ keys: z.array(z.string().min(1).max(100)).min(1).max(500) }).safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: "Geçersiz sıra." });
  const known = new Set(waitingOrder().map((r) => r.key));
  const keys = [...new Set(parsed.data.keys)].filter((k) => known.has(k));
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM waiting_order");
    const add = db.prepare("INSERT INTO waiting_order (key, sort) VALUES (?, ?)");
    keys.forEach((k, i) => add.run(k, i));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  res.json({ order: waitingOrder() });
});
