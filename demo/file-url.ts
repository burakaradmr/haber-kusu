import { db } from "../server/db";
import { added } from "./shim/multer";

const samples = import.meta.glob<string>("./files/*", { eager: true, query: "?url", import: "default" });

export function fileUrl(id: string): string {
  const stored = String(db.prepare("SELECT stored_name FROM files WHERE id = ?").get(id)?.stored_name ?? "");
  return added.get(stored) ?? samples[`./files/${stored}`] ?? "";
}
