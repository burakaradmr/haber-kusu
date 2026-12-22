import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ww-tasks-"));
process.env.NODE_ENV = "test";
process.env.WW_AI_DISABLED = "1";
process.env.WW_HIDE_DEMO = "1";
process.env.WW_DB_PATH = path.join(dir, "test.db");
const { db } = await import("../db.js");
const AT = "2026-12-22T10:00:00.000Z";
for (const id of ["ws_t1", "ws_t2"])
  db.prepare("INSERT INTO workspaces (id, whatsapp_group_name, whatsapp_jid, matched_prefix, client_name, created_at) VALUES (?, ?, ?, '@', ?, ?)").run(id, id, `${id}@s.whatsapp.net`, id, AT);
const message = (id: string, ws: string, body: string) => db.prepare("INSERT INTO messages (id, workspace_id, sender_name, direction, body, sent_at) VALUES (?, ?, 'Ada', 'inbound', ?, ?)").run(id, ws, body, AT);
message("m1", "ws_t1", "Notları atar mısın?");
message("m2", "ws_t1", "[Görsel] tahta");
message("x1", "ws_t2", "başka sohbet");
// Önceki sürümden kalan kayıtlar: durum ve mesaj sütunları henüz yok.
const old = db.prepare("INSERT INTO todos (id, workspace_id, title, details, completed, source, created_at) VALUES (?, 'ws_t1', ?, ?, ?, 'ai_chat', ?)");
old.run("eski1", "Eski iş", `Kaynak: Ada · ${AT} · m1`, 1, AT);
old.run("eski2", "Elle yazılmış", "kendi notum", 0, AT);
const { app } = await import("../index.js");
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
after(() => { server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const call = async (method: string, url: string, body?: object) => {
  const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
};
const tasks = async () => (await call("GET", "/todos")).body.tasks as any[];

test("Older to-dos keep their state and find the message they came from", async () => {
  const [a, b] = ["eski1", "eski2"].map((id) => id);
  const all = await tasks();
  const one = all.find((t) => t.id === a), two = all.find((t) => t.id === b);
  assert.deepEqual([one.status, one.completed, one.messageId, one.details, one.quote], ["done", true, "m1", "", { who: "Ada", mine: false, text: "Notları atar mısın?" }]);
  assert.deepEqual([two.status, two.messageId, two.details, two.quote], ["open", undefined, "kendi notum", null]);
});

test("A message becomes a to-do that moves through its states", async () => {
  const made = await call("POST", "/workspaces/ws_t1/todos", { title: " Tahtayı yaz ", messageId: "m2", dueDate: "2026-12-25T20:59:00.000Z", priority: "yuksek" });
  assert.equal(made.status, 201);
  const id = made.body.todo.id;
  const find = async () => (await tasks()).find((t) => t.id === id);
  const t = await find();
  assert.deepEqual([t.title, t.status, t.messageId, t.dueDate, t.priority, t.quote.text], ["Tahtayı yaz", "open", "m2", "2026-12-25T20:59:00.000Z", "yuksek", "Fotoğraf: tahta"]);
  assert.equal((await call("PATCH", `/todos/${id}`, { status: "doing" })).body.completed, false);
  const kept = await find();
  assert.deepEqual([kept.status, kept.dueDate, kept.priority, kept.title], ["doing", t.dueDate, "yuksek", "Tahtayı yaz"], "yalnız istenen alan değişir");
  const open = async () => (await call("GET", "/workspaces")).body.workspaces.find((w: any) => w.id === "ws_t1").openTodoCount;
  assert.equal(await open(), 2, "yapılan iş hâlâ bitmemiş sayılır");
  await call("PATCH", `/todos/${id}`, { status: "done" });
  assert.equal(await open(), 1);
  await call("PATCH", `/todos/${id}`, { completed: false, dueDate: null });
  assert.deepEqual([(await find()).status, (await find()).dueDate], ["open", null]);
});

test("Wrong message, state or date is refused", async () => {
  assert.equal((await call("POST", "/workspaces/ws_t1/todos", { title: "a", messageId: "x1" })).status, 400);
  assert.equal((await call("POST", "/workspaces/ws_t1/todos", { title: "a", dueDate: "yarın" })).status, 400);
  assert.equal((await call("PATCH", "/todos/eski2", { status: "belki" })).status, 400);
  assert.equal((await tasks()).length, 3);
});

test("Marking a message counts it on its chat and lifts it among the waiting, removing the mark undoes both", async () => {
  const mark = (state: string) => call("PUT", "/workspaces/ws_t2/memory/x1", { state });
  const seen = async () => {
    const chat = (await call("GET", "/workspaces")).body.workspaces.find((w: any) => w.id === "ws_t2");
    const wait = (await call("GET", "/companies")).body.queue.find((w: any) => w.workspaceId === "ws_t2");
    return [chat.markedCount, wait?.news, wait?.marked];
  };
  assert.deepEqual(await seen(), [0, false, []]);
  assert.equal((await mark("pinned")).status, 200);
  assert.deepEqual(await seen(), [1, true, ["x1"]]);
  await mark("suggested");
  assert.deepEqual(await seen(), [0, false, []]);
});
