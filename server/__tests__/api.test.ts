import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http, { type Server } from "node:http";
import { once } from "node:events";
import { evaluateChatName } from "../filter.js";

describe("evaluateChatName", () => {
  const baseSettings = {
    prefixes: ["ABC"],
    separator: "-",
    caseSensitive: false,
  };

  it("matches the ABC prefix and extracts the client name", () => {
    const result = evaluateChatName("  ABC - Burak  ", baseSettings);
    assert.equal(result.matched, true);
    assert.equal(result.matchedPrefix, "ABC");
    assert.equal(result.clientName, "Burak");
    assert.match(result.reason, /ABC/);
  });

  it("supports dash-like separators and optional whitespace", () => {
    for (const chatName of [
      "ABC - Burak",
      "ABC-Burak",
      "ABC – Burak",
      "ABC — Burak",
      "ABC   -   Burak",
    ]) {
      const result = evaluateChatName(chatName, baseSettings);
      assert.equal(result.matched, true, `expected match for ${chatName}`);
      assert.equal(result.clientName, "Burak");
    }
  });

  it("supports custom separators and falls back to dash when empty", () => {
    const pipe = evaluateChatName("ABC | Deniz", {
      ...baseSettings,
      separator: "|",
    });
    assert.equal(pipe.matched, true);
    assert.equal(pipe.clientName, "Deniz");

    const wrongSeparator = evaluateChatName("ABC - Deniz", {
      ...baseSettings,
      separator: "|",
    });
    assert.equal(wrongSeparator.matched, false);

    const colon = evaluateChatName("ABC::Kaan", {
      ...baseSettings,
      separator: "::",
    });
    assert.equal(colon.matched, true);
    assert.equal(colon.clientName, "Kaan");

    const fallback = evaluateChatName("ABC - Ayşe", {
      ...baseSettings,
      separator: "   ",
    });
    assert.equal(fallback.matched, true);
    assert.equal(fallback.clientName, "Ayşe");
  });

  it("supports custom prefixes and trims/filters configured entries", () => {
    const settings = {
      ...baseSettings,
      prefixes: ["  ACME  ", "", "Beta"],
    };

    const acme = evaluateChatName("ACME - Deniz", settings);
    assert.equal(acme.matched, true);
    assert.equal(acme.matchedPrefix, "ACME");
    assert.equal(acme.clientName, "Deniz");

    const beta = evaluateChatName("Beta - Efe", settings);
    assert.equal(beta.matched, true);
    assert.equal(beta.matchedPrefix, "Beta");
    assert.equal(beta.clientName, "Efe");

    const other = evaluateChatName("ABC - Burak", settings);
    assert.equal(other.matched, false);
    assert.equal(other.matchedPrefix, null);
    assert.equal(other.clientName, null);
  });

  it("treats regex-special characters in prefixes literally", () => {
    const settings = { ...baseSettings, prefixes: ["ABC+"] };
    const exact = evaluateChatName("ABC+ - Kaan", settings);
    assert.equal(exact.matched, true);
    assert.equal(exact.matchedPrefix, "ABC+");
    assert.equal(exact.clientName, "Kaan");

    const loose = evaluateChatName("ABC - Kaan", settings);
    assert.equal(loose.matched, false);
  });

  it("respects case sensitivity", () => {
    const insensitive = evaluateChatName("abc - burak", baseSettings);
    assert.equal(insensitive.matched, true);
    assert.equal(insensitive.matchedPrefix, "ABC");
    assert.equal(insensitive.clientName, "burak");

    const sensitiveSettings = { ...baseSettings, caseSensitive: true };
    const wrongCase = evaluateChatName("abc - burak", sensitiveSettings);
    assert.equal(wrongCase.matched, false);
    assert.equal(wrongCase.clientName, null);

    const rightCase = evaluateChatName("ABC - Burak", sensitiveSettings);
    assert.equal(rightCase.matched, true);
    assert.equal(rightCase.clientName, "Burak");
  });

  it("ignores personal chats, malformed names, empty names, and missing prefixes", () => {
    const personal = evaluateChatName("Aile Grubu", baseSettings);
    assert.equal(personal.matched, false);
    assert.equal(personal.matchedPrefix, null);
    assert.equal(personal.clientName, null);
    assert.match(personal.reason, /filtrelendi/);

    for (const chatName of ["ABC Burak", "ABC - ", "ABC -    ", "ABC", ""]) {
      const result = evaluateChatName(chatName, baseSettings);
      assert.equal(result.matched, false, `expected no match for "${chatName}"`);
      assert.equal(result.clientName, null);
    }

    const noPrefixes = evaluateChatName("ABC - Burak", {
      ...baseSettings,
      prefixes: ["", "  "],
    });
    assert.equal(noPrefixes.matched, false);
    assert.equal(noPrefixes.matchedPrefix, null);
    assert.equal(noPrefixes.clientName, null);
  });
});

describe("HTTP API", () => {
  let server: Server;
  let baseUrl = "";
  let tempDir = "";
  let originalCwd = "";
  let db: { close: () => void };
  let normalizePairingPhone: (raw?: string | null) => string | null;

  async function request(
    method: string,
    urlPath: string,
    body?: unknown,
    headers?: Record<string, string>
  ): Promise<{ status: number; body: any; text: string; headers: Headers }> {
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        ...(body === undefined || isForm ? {} : { "content-type": "application/json" }),
        ...(headers || {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  async function resetSettings(overrides: Record<string, unknown> = {}) {
    const res = await request("PUT", "/api/settings", {
      companyName: "ABC Danışmanlık",
      prefixes: ["ABC"],
      separator: "-",
      caseSensitive: false,
      autoCreateWorkspace: true,
      whatsappProvider: "simulator",
      evolutionBaseUrl: "",
      evolutionInstance: "",
      evolutionApiKey: "",
      ...overrides,
    });
    assert.equal(res.status, 200);
    return res;
  }

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "whatsapp-workspace-test-"));
    originalCwd = process.cwd();
    process.env.NODE_ENV = "test";
    process.env.WW_AI_DISABLED = "1";
    process.env.WW_DB_PATH = path.join(tempDir, "test.db");
    process.chdir(tempDir);

    (await import("./seed.js")).seedIfEmpty();
    const indexModule = await import("../index.js");
    const dbModule = await import("../db.js");
    const waModule = await import("../whatsapp.js");
    db = dbModule.db;
    normalizePairingPhone = waModule.normalizePairingPhone;

    server = indexModule.app.listen(0);
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address !== "object") {
      throw new Error("Test server address is unavailable");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    db.close();
    process.chdir(originalCwd);
    for (const f of fs.readdirSync(tempDir)) fs.rmSync(path.join(tempDir, f), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    // Kod yeni değiştiyse tsx'in derleyici süreci bu klasörde başlar; Windows o kapanana kadar boş klasörü sildirmez.
    try { fs.rmdirSync(tempDir); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EBUSY") throw e; }
  });

  it("GET /api/health returns service status", async () => {
    const res = await request("GET", "/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.service, "whatsapp-workspace");
    assert.equal(res.body.version, "0.1.0");
    assert.ok(!Number.isNaN(Date.parse(res.body.time)));
  });

  it("GET /api/workspaces returns seeded workspaces, settings, and ignored count", async () => {
    const res = await request("GET", "/api/workspaces");
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.workspaces));
    assert.equal(res.body.workspaces.length, 4);
    assert.ok(
      res.body.workspaces.some(
        (workspace: { whatsappGroupName: string }) =>
          workspace.whatsappGroupName === "ABC - Burak"
      )
    );
    assert.equal(res.body.settings.companyName, "ABC Danışmanlık");
    assert.deepEqual(res.body.settings.prefixes, ["ABC"]);
    assert.equal(res.body.settings.separator, "-");
    assert.equal(res.body.ignoredCount, 4);
  });

  it("POST /api/whatsapp/ingest filters out ignored personal chats", async () => {
    const beforeRes = await request("GET", "/api/workspaces");
    const res = await request("POST", "/api/whatsapp/ingest", {
      chatName: "Aile Grubu",
      senderName: "Annem",
      body: "Akşam yemeğe geliyor musun?",
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.accepted, false);
    assert.equal(res.body.filtered, true);
    assert.equal(res.body.log.matched, false);
    assert.equal(res.body.log.matchedPrefix, null);
    assert.equal(res.body.log.chatName, "Aile Grubu");

    const afterRes = await request("GET", "/api/workspaces");
    assert.equal(
      afterRes.body.workspaces.length,
      beforeRes.body.workspaces.length
    );
    assert.equal(
      afterRes.body.ignoredCount,
      beforeRes.body.ignoredCount + 1
    );
  });

  it("POST /api/whatsapp/ingest auto-creates a workspace for a matched new client", async () => {
    const res = await request("POST", "/api/whatsapp/ingest", {
      chatName: "ABC - Yeni Müşteri",
      senderName: "Yeni Müşteri",
      body: "Merhaba, projeyi konuşalım.",
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.accepted, true);
    assert.equal(res.body.filtered, false);
    assert.equal(res.body.createdWorkspace, true);
    assert.match(res.body.workspaceId, /^ws_/);
    assert.match(res.body.messageId, /^msg_/);
    assert.equal(res.body.log.matched, true);
    assert.equal(res.body.log.matchedPrefix, "ABC");

    const detail = await request(
      "GET",
      `/api/workspaces/${res.body.workspaceId}`
    );
    assert.equal(detail.status, 200);
    assert.equal(
      detail.body.workspace.whatsappGroupName,
      "ABC - Yeni Müşteri"
    );
    assert.equal(detail.body.workspace.clientName, "Yeni Müşteri");
    assert.equal(detail.body.workspace.matchedPrefix, "ABC");
    assert.equal(detail.body.workspace.messages.length, 1);
    assert.equal(detail.body.workspace.messages[0].direction, "inbound");
    assert.equal(
      detail.body.workspace.messages[0].body,
      "Merhaba, projeyi konuşalım."
    );
  });

  it("POST, PATCH, and DELETE todo endpoints manage a todo", async () => {
    const created = await request("POST", "/api/workspaces/ws_burak/todos", {
      title: "  Test görevi  ",
      details: "Test detayı",
      priority: "yuksek",
      dueDate: "2026-12-31",
    });
    assert.equal(created.status, 201);
    const todo = created.body.todo;
    assert.match(todo.id, /^todo_/);
    assert.equal(todo.workspaceId, "ws_burak");
    assert.equal(todo.title, "Test görevi");
    assert.equal(todo.details, "Test detayı");
    assert.equal(todo.priority, "yuksek");
    assert.equal(todo.dueDate, "2026-12-31");
    assert.equal(todo.completed, false);
    assert.equal(todo.source, "manual");

    const patched = await request("PATCH", `/api/todos/${todo.id}`, {
      completed: true,
      title: "Güncel görev",
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.ok, true);
    assert.equal(patched.body.id, todo.id);
    assert.equal(patched.body.completed, true);
    assert.equal(patched.body.title, "Güncel görev");

    const detail = await request("GET", "/api/workspaces/ws_burak");
    const stored = detail.body.workspace.todos.find(
      (item: { id: string }) => item.id === todo.id
    );
    assert.ok(stored);
    assert.equal(stored.completed, true);
    assert.equal(stored.title, "Güncel görev");

    const deleted = await request("DELETE", `/api/todos/${todo.id}`);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { deleted: true });

    const missing = await request("DELETE", `/api/todos/${todo.id}`);
    assert.equal(missing.status, 404);
  });

  it("POST, PATCH, and DELETE event endpoints manage an event", async () => {
    const created = await request(
      "POST",
      "/api/workspaces/ws_burak/events",
      {
        title: "  Test etkinliği  ",
        description: "Etkinlik açıklaması",
        startsAt: "2026-12-31T10:00:00.000Z",
        eventType: "teslim",
      }
    );
    assert.equal(created.status, 201);
    const event = created.body.event;
    assert.match(event.id, /^evt_/);
    assert.equal(event.workspaceId, "ws_burak");
    assert.equal(event.title, "Test etkinliği");
    assert.equal(event.description, "Etkinlik açıklaması");
    assert.equal(event.startsAt, "2026-12-31T10:00:00.000Z");
    assert.equal(event.eventType, "teslim");
    assert.equal(event.completed, false);
    assert.equal(event.endsAt, null);

    const patched = await request("PATCH", `/api/events/${event.id}`, {
      completed: true,
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.ok, true);
    assert.equal(patched.body.id, event.id);
    assert.equal(patched.body.completed, true);

    const detail = await request("GET", "/api/workspaces/ws_burak");
    const stored = detail.body.workspace.events.find(
      (item: { id: string }) => item.id === event.id
    );
    assert.ok(stored);
    assert.equal(stored.completed, true);

    const deleted = await request("DELETE", `/api/events/${event.id}`);
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { deleted: true });

    const missing = await request("DELETE", `/api/events/${event.id}`);
    assert.equal(missing.status, 404);
  });

  it("POST /api/workspaces/:id/messages adds a message with explicit and default fields", async () => {
    const created = await request("POST", "/api/workspaces/ws_burak/messages", {
      body: "  API üzerinden test mesajı  ",
      direction: "outbound",
      senderName: "Test Ekibi",
      aiGenerated: true,
    });
    assert.equal(created.status, 201);
    const message = created.body.message;
    assert.match(message.id, /^msg_/);
    assert.equal(message.workspaceId, "ws_burak");
    assert.equal(message.body, "API üzerinden test mesajı");
    assert.equal(message.direction, "outbound");
    assert.equal(message.senderName, "Test Ekibi");
    assert.equal(message.aiGenerated, true);

    const defaults = await request(
      "POST",
      "/api/workspaces/ws_burak/messages",
      { body: "Varsayılan yön testi" }
    );
    assert.equal(defaults.status, 201);
    assert.equal(defaults.body.message.direction, "outbound");
    assert.equal(defaults.body.message.senderName, "ABC Danışmanlık Ekip");
    assert.equal(defaults.body.message.aiGenerated, false);

    const detail = await request("GET", "/api/workspaces/ws_burak");
    const stored = detail.body.workspace.messages.find(
      (item: { id: string }) => item.id === message.id
    );
    assert.ok(stored);
    assert.equal(stored.body, "API üzerinden test mesajı");
  });

  it("PUT /api/settings updates and normalizes settings", async () => {
    const updated = await request("PUT", "/api/settings", {
      companyName: "ACME Danışmanlık",
      prefixes: ["ACME", "  Beta  "],
      separator: "|",
      caseSensitive: true,
      autoCreateWorkspace: false,
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.settings.companyName, "ACME Danışmanlık");
    assert.deepEqual(updated.body.settings.prefixes, ["ACME", "Beta"]);
    assert.equal(updated.body.settings.separator, "|");
    assert.equal(updated.body.settings.caseSensitive, true);
    assert.equal(updated.body.settings.autoCreateWorkspace, false);

    const fetched = await request("GET", "/api/settings");
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.settings.companyName, "ACME Danışmanlık");
    assert.deepEqual(fetched.body.settings.prefixes, ["ACME", "Beta"]);
    assert.ok(Array.isArray(fetched.body.filteredLogs));

    const invalid = await request("PUT", "/api/settings", { prefixes: [] });
    assert.equal(invalid.status, 400);
    assert.ok(invalid.body.error);
  });

  it("POST /api/filter/test evaluates chat names with current and overridden settings", async () => {
    const current = await request("POST", "/api/filter/test", {
      chatNames: ["ACME | Deniz", "acme | Deniz", "Aile Grubu"],
    });
    assert.equal(current.status, 200);
    assert.equal(current.body.results.length, 3);
    assert.equal(current.body.results[0].chatName, "ACME | Deniz");
    assert.equal(current.body.results[0].matched, true);
    assert.equal(current.body.results[0].matchedPrefix, "ACME");
    assert.equal(current.body.results[0].clientName, "Deniz");
    assert.equal(current.body.results[1].matched, false);
    assert.equal(current.body.results[2].matched, false);
    assert.equal(current.body.results[2].clientName, null);

    const overridden = await request("POST", "/api/filter/test", {
      chatNames: ["ABC - Burak", "abc - Ali", "Kişisel Grup"],
      prefixes: ["ABC"],
      separator: "-",
      caseSensitive: false,
    });
    assert.equal(overridden.status, 200);
    assert.equal(overridden.body.results.length, 3);
    assert.equal(overridden.body.results[0].matched, true);
    assert.equal(overridden.body.results[0].clientName, "Burak");
    assert.equal(overridden.body.results[1].matched, true);
    assert.equal(overridden.body.results[1].matchedPrefix, "ABC");
    assert.equal(overridden.body.results[1].clientName, "Ali");
    assert.equal(overridden.body.results[2].matched, false);

    const invalid = await request("POST", "/api/filter/test", {
      chatNames: [],
    });
    assert.equal(invalid.status, 400);
    assert.ok(invalid.body.error);
  });

  it("normalizePairingPhone normalizes TR phone formats and rejects invalid input", () => {
    assert.equal(normalizePairingPhone("555 111 22 33"), "905551112233");
    assert.equal(normalizePairingPhone("0555 111 22 33"), "905551112233");
    assert.equal(normalizePairingPhone("+90 555 111 22 33"), "905551112233");
    assert.equal(normalizePairingPhone("0090 555 111 22 33"), "905551112233");
    assert.equal(normalizePairingPhone("+90 (0) 555 111 22 33"), "905551112233");
    assert.equal(normalizePairingPhone("12345"), null);
    assert.equal(normalizePairingPhone(""), null);
  });

  it("POST /api/whatsapp/connect rejects invalid phone numbers with 400", async () => {
    const res = await request("POST", "/api/whatsapp/connect", { phone: "123" });
    assert.equal(res.status, 400);
    assert.ok(res.body.error);
  });

  it("returns JSON 404 for unknown API routes and 400 for malformed JSON", async () => {
    const notFound = await request("GET", "/api/bilinmeyen-uc");
    assert.equal(notFound.status, 404);
    assert.ok(notFound.body.error);

    const bad = await fetch(`${baseUrl}/api/filter/test`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bozuk-json",
    });
    assert.equal(bad.status, 400);
    const body = (await bad.json()) as { error?: string };
    assert.ok(body.error);
  });

  it("validates whitespace-only fields, settings, workspaces, todos, events, and messages", async () => {
    await resetSettings();

    assert.equal((await request("PUT", "/api/settings", { companyName: "   " })).status, 400);
    assert.equal((await request("PUT", "/api/settings", { separator: "   " })).status, 400);
    assert.equal((await request("PUT", "/api/settings", { prefixes: ["   ", ""] })).status, 400);
    assert.equal(
      (await request("PUT", "/api/settings", { evolutionBaseUrl: "ftp://gecersiz" })).status,
      400
    );
    const normalized = await request("PUT", "/api/settings", {
      prefixes: [" ABC ", "ABC", "Beta "],
    });
    assert.equal(normalized.status, 200);
    assert.deepEqual(normalized.body.settings.prefixes, ["ABC", "Beta"]);
    await resetSettings();

    assert.equal((await request("POST", "/api/workspaces", { clientName: "   " })).status, 400);
    const createdWs = await request("POST", "/api/workspaces", {
      clientName: "  Deniz  ",
      companyOrRole: "  Pazarlama Müdürü  ",
    });
    assert.equal(createdWs.status, 201);
    assert.equal(createdWs.body.workspace.whatsappGroupName, "ABC - Deniz");
    assert.equal(createdWs.body.workspace.clientName, "Deniz");
    assert.equal(createdWs.body.workspace.companyOrRole, "Pazarlama Müdürü");
    const duplicate = await request("POST", "/api/workspaces", { clientName: "deniz" });
    assert.equal(duplicate.status, 409);
    const deletedWs = await request("DELETE", `/api/workspaces/${createdWs.body.workspace.id}`);
    assert.equal(deletedWs.status, 200);
    assert.equal((await request("DELETE", `/api/workspaces/${createdWs.body.workspace.id}`)).status, 404);

    assert.equal(
      (await request("POST", "/api/workspaces/ws_burak/messages", { body: "   " })).status,
      400
    );
    assert.equal(
      (await request("POST", "/api/workspaces/ws_burak/todos", { title: "   " })).status,
      400
    );
    assert.equal(
      (await request("POST", "/api/workspaces/ws_burak/events", {
        title: "   ",
        startsAt: "2026-12-31T10:00:00.000Z",
      })).status,
      400
    );
    assert.equal(
      (await request("POST", "/api/workspaces/ws_burak/events", {
        title: "Geçersiz tarih",
        startsAt: "tarih-degil",
      })).status,
      400
    );

    const todo = await request("POST", "/api/workspaces/ws_burak/todos", { title: "Geçerli görev" });
    assert.equal(todo.status, 201);
    assert.equal(
      (await request("PATCH", `/api/todos/${todo.body.todo.id}`, { title: "   " })).status,
      400
    );
    assert.equal(
      (await request("PATCH", `/api/todos/${todo.body.todo.id}`, { completed: "evet" })).status,
      400
    );
  });

  it("enforces webhook secret in webhook mode and respects autoCreateWorkspace=false", async () => {
    await resetSettings({ whatsappProvider: "webhook" });
    const settingsRes = await request("GET", "/api/settings");
    const secret = settingsRes.body.settings.webhookSecret as string;
    assert.ok(secret.startsWith("whsec_"));

    const payload = {
      chatName: "ABC - Güvenlik Testi",
      senderName: "Güvenlik",
      body: "Webhook üzerinden geldi.",
    };
    assert.equal((await request("POST", "/api/whatsapp/ingest", payload)).status, 401);
    assert.equal(
      (await request("POST", "/api/whatsapp/ingest", payload, { "x-webhook-secret": "yanlis" })).status,
      401
    );
    const accepted = await request("POST", "/api/whatsapp/ingest", payload, {
      "x-webhook-secret": secret,
    });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.body.accepted, true);
    assert.equal(accepted.body.log.chatName, "ABC - Güvenlik Testi");

    await resetSettings({ autoCreateWorkspace: false });
    const beforeCount = (await request("GET", "/api/workspaces")).body.workspaces.length;
    const blocked = await request("POST", "/api/whatsapp/ingest", {
      chatName: "ABC - Otomatik Kapalı",
      senderName: "Test",
      body: "Çalışma alanı açılmamalı.",
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body.accepted, false);
    assert.equal(blocked.body.filtered, false);
    assert.match(blocked.body.reason, /otomatik/i);
    const afterCount = (await request("GET", "/api/workspaces")).body.workspaces.length;
    assert.equal(afterCount, beforeCount);
    await resetSettings();
  });

  it("uploads, downloads, and deletes sample files including Turkish filenames", async () => {
    await resetSettings();

    const form = new FormData();
    form.append("file", new Blob(["merhaba dünya\n"], { type: "text/plain" }), "Sürpriz Rapor.txt");
    form.append("note", "  örnek not  ");
    const uploaded = await request("POST", "/api/workspaces/ws_ali/files", form);
    assert.equal(uploaded.status, 201);
    const file = uploaded.body.file;
    assert.match(file.id, /^fil_/);
    assert.equal(file.workspaceId, "ws_ali");
    assert.equal(file.originalName, "Sürpriz Rapor.txt");
    assert.equal(file.note, "örnek not");
    assert.equal(file.source, "upload");
    assert.equal(file.sizeBytes, Buffer.byteLength("merhaba dünya\n"));

    const detail = await request("GET", "/api/workspaces/ws_ali");
    assert.ok(detail.body.workspace.files.some((f: { id: string }) => f.id === file.id));

    const download = await fetch(`${baseUrl}/api/files/${file.id}/download`);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), "merhaba dünya\n");

    const removed = await request("DELETE", `/api/files/${file.id}`);
    assert.equal(removed.status, 200);
    assert.equal((await fetch(`${baseUrl}/api/files/${file.id}/download`)).status, 404);

    const missingWsForm = new FormData();
    missingWsForm.append("file", new Blob(["x"]), "x.txt");
    const missingWs = await request("POST", "/api/workspaces/ws_yok/files", missingWsForm);
    assert.equal(missingWs.status, 404);
    assert.equal(fs.existsSync(path.join(tempDir, "data", "uploads", "ws_yok")), false);

    const seededDetail = await request("GET", "/api/workspaces/ws_burak");
    const seededFile = seededDetail.body.workspace.files.find(
      (f: { originalName: string }) => f.originalName === "ABC-Burak-Kampanya-Brief.txt"
    );
    assert.ok(seededFile);
    const seededDownload = await fetch(`${baseUrl}/api/files/${seededFile.id}/download`);
    assert.equal(seededDownload.status, 200);
    assert.match(await seededDownload.text(), /Kampanya Özeti/);
  });

  it("AI endpoints fall back to deterministic local heuristics when AI is disabled", async () => {
    await resetSettings();

    const draft = await request("POST", "/api/workspaces/ws_burak/ai/draft", {
      instruction: "Kısa bir yanıt yaz",
    });
    assert.equal(draft.status, 200);
    assert.equal(draft.body.usedModel, "local-heuristic");
    assert.ok(draft.body.draft.length > 10);
    assert.match(draft.body.appliedContext, /Dengeli/);

    const profile = await request("POST", "/api/workspaces/ws_burak/profile/analyze");
    assert.equal(profile.status, 200);
    assert.equal(profile.body.usedModel, "local-heuristic");
    assert.match(profile.body.profile.summary, /Burak/);
    assert.ok(Array.isArray(profile.body.profile.doList));
    assert.match(profile.body.profile.manualNotes, /Cuma öğleden sonra/);

    const updated = await request("PUT", "/api/workspaces/ws_burak/profile", {
      manualNotes: "Yeni ekip notu",
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.profile.manualNotes, "Yeni ekip notu");
    assert.equal(
      (await request("PUT", "/api/workspaces/ws_burak/profile", { summary: "   " })).status,
      400
    );

    const draftWith = async (manualNotes: string) => {
      await request("PUT", "/api/workspaces/ws_zeynep/profile", { manualNotes });
      return (await request("POST", "/api/workspaces/ws_zeynep/ai/draft")).body.draft as string;
    };
    assert.match(await draftWith("Samimi, net cevap ister"), /^Selam/);
    assert.doesNotMatch(await draftWith("Kurumsal, ciddi yaz"), /^Selam/);

    const extracted = await request("POST", "/api/workspaces/ws_zeynep/todos/extract");
    assert.equal(extracted.status, 201);
    assert.equal(extracted.body.usedModel, "local-heuristic");
    assert.equal(extracted.body.created.length, 1);
    assert.match(extracted.body.created[0].title, /Zeynep talebini yanıtla/);
    const repeated = await request("POST", "/api/workspaces/ws_zeynep/todos/extract");
    assert.equal(repeated.status, 201);
    assert.equal(repeated.body.created.length, 0);
  });

  it("warns when an outbound message cannot be delivered to WhatsApp but still stores it", async () => {
    await resetSettings();
    const dbModule = await import("../db.js");
    dbModule.db
      .prepare("UPDATE workspaces SET whatsapp_jid = ? WHERE id = ?")
      .run("905550000000@s.whatsapp.net", "ws_burak");

    try {
      const sent = await request("POST", "/api/workspaces/ws_burak/messages", {
        body: "Bağlı değilken deneme mesajı",
        direction: "outbound",
      });
      assert.equal(sent.status, 201);
      assert.equal(sent.body.whatsappSent, false);
      assert.match(sent.body.whatsappWarning, /WhatsApp bağlı değil/);
      assert.equal(sent.body.message.body, "Bağlı değilken deneme mesajı");
    } finally {
      dbModule.db.prepare("UPDATE workspaces SET whatsapp_jid = NULL WHERE id = ?").run("ws_burak");
    }
  });

  it("supports Evolution API group sync, webhook ingest, and outbound sending with a mock server", async () => {
    await resetSettings();
    const groupJid = "120363000000000000@g.us";
    const sentBodies: Array<{ number?: string; text?: string }> = [];

    const mockServer = http.createServer((req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.headers.apikey !== "evo-key") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/group/fetchAllGroups/evo-test") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify([
            { id: groupJid, subject: "ABC - Evo Müşteri", size: 5 },
            { id: "120363000000000001@g.us", subject: "Aile Grubu", size: 4 },
          ])
        );
        return;
      }
      if (req.method === "POST" && url.pathname === "/message/sendText/evo-test") {
        let raw = "";
        req.on("data", (chunk) => (raw += chunk));
        req.on("end", () => {
          const parsedBody = JSON.parse(raw) as { number?: string; text?: string };
          sentBodies.push(parsedBody);
          if (parsedBody.text?.includes("FAIL")) {
            res.writeHead(500, { "content-type": "application/json" });
            res.end(JSON.stringify({ error: "boom" }));
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ status: "ok" }));
        });
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });
    mockServer.listen(0, "127.0.0.1");
    await once(mockServer, "listening");
    const address = mockServer.address();
    assert.ok(address && typeof address === "object");
    const mockUrl = `http://127.0.0.1:${address.port}`;

    try {
      await resetSettings({
        whatsappProvider: "evolution",
        evolutionBaseUrl: mockUrl,
        evolutionInstance: "evo-test",
        evolutionApiKey: "evo-key",
      });

      const sync = await request("POST", "/api/whatsapp/sync-groups");
      assert.equal(sync.status, 200);
      assert.equal(sync.body.matched, 1);
      assert.equal(sync.body.ignored, 1);
      assert.deepEqual(sync.body.groups, ["ABC - Evo Müşteri"]);

      const list = await request("GET", "/api/workspaces");
      const evoWs = list.body.workspaces.find(
        (w: { whatsappGroupName: string }) => w.whatsappGroupName === "ABC - Evo Müşteri"
      );
      assert.ok(evoWs);
      assert.equal(evoWs.whatsappJid, groupJid);

      const eventPayload = {
        event: "messages.upsert",
        instance: "evo-test",
        data: {
          key: {
            remoteJid: groupJid,
            fromMe: false,
            id: "EVO-MSG-1",
            participant: "905551112233@s.whatsapp.net",
          },
          pushName: "Evo Müşteri",
          message: { conversation: "Merhaba, teklif hazır mı?" },
          messageTimestamp: 1766000000,
        },
      };
      assert.equal((await request("POST", "/api/whatsapp/ingest", eventPayload)).status, 401);
      const ingested = await request("POST", "/api/whatsapp/ingest", eventPayload, {
        apikey: "evo-key",
      });
      assert.equal(ingested.status, 201);
      assert.equal(ingested.body.accepted, true);
      assert.equal(ingested.body.workspaceId, evoWs.id);

      const ignoredEvent = await request(
        "POST",
        "/api/whatsapp/ingest",
        { event: "connection.update", instance: "evo-test", data: { state: "open" } },
        { apikey: "evo-key" }
      );
      assert.equal(ignoredEvent.status, 200);
      assert.equal(ignoredEvent.body.ignored, true);

      const selfEcho = await request(
        "POST",
        "/api/whatsapp/ingest",
        {
          event: "messages.upsert",
          data: {
            key: { remoteJid: groupJid, fromMe: true, id: "EVO-ECHO" },
            message: { conversation: "Yankı" },
          },
        },
        { apikey: "evo-key" }
      );
      assert.equal(selfEcho.status, 200);
      assert.equal(selfEcho.body.ignored, true);

      const detail = await request("GET", `/api/workspaces/${evoWs.id}`);
      assert.equal(detail.body.workspace.messages.length, 1);
      assert.equal(detail.body.workspace.messages[0].body, "Merhaba, teklif hazır mı?");
      assert.equal(detail.body.workspace.messages[0].senderName, "Evo Müşteri");
      assert.equal(detail.body.workspace.messages[0].direction, "inbound");

      const sent = await request("POST", `/api/workspaces/${evoWs.id}/messages`, {
        body: "Merhaba, teklif hazır.",
        direction: "outbound",
      });
      assert.equal(sent.status, 201);
      assert.equal(sent.body.whatsappSent, true);
      assert.equal(sentBodies[0]?.number, groupJid);
      assert.equal(sentBodies[0]?.text, "Merhaba, teklif hazır.");

      const failed = await request("POST", `/api/workspaces/${evoWs.id}/messages`, {
        body: "FAIL gönderim denemesi",
        direction: "outbound",
      });
      assert.equal(failed.status, 201);
      assert.equal(failed.body.whatsappSent, false);
      assert.match(failed.body.whatsappWarning, /Evolution API/);
    } finally {
      await resetSettings();
      await new Promise<void>((resolve) => {
        mockServer.close(() => resolve());
        mockServer.closeAllConnections?.();
      });
    }
  });

  it("Grubu açmak sayacı silmez, eski özet yeni mesajı okundu yapmaz", async () => {
    await resetSettings();
    const send = (body: string) => request("POST", "/api/whatsapp/ingest", {
      chatName: "ABC - Sınıf", senderName: "Öğrenci", body,
    });
    const first = await send("Sınav salı");
    const path = "/api/workspaces/" + first.body.workspaceId;
    for (let i=1;i<237;i++) await send("Mesaj "+i);
    assert.equal((await request("GET",path)).body.workspace.unreadCount,237);
    const digest = (await request("POST",path+"/digest")).body;
    assert.equal(digest.count,237);
    assert.equal(digest.mode,"local");
    const last = await send("Sınav ertelendi");
    for (let i=0;i<2;i++) {
      assert.equal((await request("POST",path+"/read",{through:digest.through})).status,200);
    }
    const next = (await request("POST",path+"/digest")).body;
    assert.equal(next.count,1);
    assert.equal(next.through,last.body.messageId);
    assert.equal((await request("POST",path+"/read",{through:"unknown"})).status,404);
    await request("POST",path+"/read",{through:next.through});
    assert.equal((await request("POST",path+"/digest")).status,409);
  });
  it("Telefon geçmişinden yalnız seçili grubun son 137 gelen mesajını alır ve tekrarları saymaz", async () => {
    const { UnreadHistory } = await import("../history.js");
    const { extractMessageText } = await import("../whatsapp.js");
    const group = "12/A Sınıf Grubu";
    await resetSettings({ prefixes: ["="+group] });
    const jid = "class@g.us";
    const names = new Map<string,string>();
    const message = (i:number,remoteJid=jid,fromMe=false) => ({
      key:{remoteJid,id:"test-"+i,fromMe},
      messageTimestamp:1700000000+i,
      message:{conversation:"Duyuru "+i},
    });
    const chats = [{id:jid,name:group,unreadCount:137},
      {id:"friend@s.whatsapp.net",name:group,unreadCount:1},
      {id:"other@g.us",name:"Başka grup",unreadCount:1}];
    const pages = Array.from({length:140},(_,i)=>message(140-i));
    const history = new UnreadHistory();
    const older:number[]=[];
    const fetchOlder = async (count:number) => { older.push(count); return "ref"; };
    await history.ingest({chats,messages:[message(150,jid,true),message(149,chats[1].id),message(148,chats[2].id),...pages.slice(0,100)]},names,extractMessageText,fetchOlder);
    assert.deepEqual(older,[37]);
    assert.equal(history.missing,37);
    await history.ingest({chats:[],messages:pages.slice(95)},names,extractMessageText,fetchOlder);
    assert.equal(history.missing,0);
    assert.equal(history.imported,137);
    const list = (await request("GET","/api/workspaces")).body.workspaces;
    const ws = list.find((w:{clientName:string})=>w.clientName===group);
    const path = "/api/workspaces/"+ws.id;
    const detail = (await request("GET",path)).body.workspace;
    assert.equal(detail.unreadCount,137);
    assert.equal(detail.messages.length,137);
    assert.equal(detail.messages[0].body,"Duyuru 4");
    const digest = (await request("POST",path+"/digest")).body;
    assert.equal(digest.items[0].text,"Duyuru 4");
    assert.equal(digest.items.at(-1).text,"Duyuru 140");
    await request("POST",path+"/read",{through:digest.through});
    const replay = new UnreadHistory();
    await replay.ingest({chats,messages:pages},names,extractMessageText,fetchOlder);
    assert.equal(replay.imported,0);
    assert.equal((await request("GET",path)).body.workspace.unreadCount,0);
    await request("DELETE",path);
    assert.deepEqual((await request("GET","/api/settings")).body.settings.prefixes,[],"kaldırılan grup kuralıyla geri gelmez");
  });

  it("Keeps real groups separate from seed data and attributes preferences to the named customer", async () => {
    await resetSettings({prefixes:["Firma","ABC"]});
    const {syncDiscoveredGroups} = await import("../groups.js");
    const {getSettings,findGroupWorkspace} = await import("../db.js");
    syncDiscoveredGroups([{jid:"real@g.us",subject:"ABC - Burak"}],getSettings());
    const live = findGroupWorkspace("real@g.us","ABC - Burak")!;
    assert.notEqual(live.id,"ws_burak");
    const detail = await request("GET","/api/workspaces/"+live.id);
    assert.equal(detail.body.workspace.messages.length,0);
    // Tek mesaj üslubu göstermez; yalnız açıkça istenen uzunluk ve hız alınır.
    for(const [name,body,tone,speed,length] of [
      ["Burak","Kanka kısa ve net cevap yeter","Dengeli ve net","normal","kisa"],
      ["Ahmet","Saygılarımla, yazılı teyit rica ederim","Dengeli ve net","normal","orta"],
      ["Ali","Geç dönmeyin, özet yeter","Dengeli ve net","acil","kisa"],
    ]) {
      const chatName="firma - "+name;
      await request("POST","/api/whatsapp/ingest",{chatName,senderName:"Başka kişi",body:"Acil, resmi yazı rica ederim"});
      const r=await request("POST","/api/whatsapp/ingest",{chatName,senderName:name,body});
      const w=(await request("GET","/api/workspaces/"+r.body.workspaceId)).body.workspace;
      assert.deepEqual([w.profile.tone,w.profile.responseSpeed,w.profile.preferredLength,w.profile.analyzedMessageCount],[tone,speed,length,1]);
    }
  });
  it("Hides unrelated chat content in diagnostic logs", async () => {
    await request("POST","/api/whatsapp/ingest",{chatName:"Private",senderName:"Test",body:"DIAGNOSTIC_SECRET"});
    const logs=(await request("GET","/api/settings")).body.filteredLogs;
    assert.ok(logs.filter((l:{matched:boolean})=>!l.matched).every((l:{messagePreview:string;senderName:string})=>!l.messagePreview&&!l.senderName));
  });
  it("Keeps pins, closed decisions, tasks and sender notes isolated", async()=>{
    await resetSettings({prefixes:["Demo"]});
    const send=(senderName:string,body:string)=>request("POST","/api/whatsapp/ingest",{chatName:"Demo - Ekip",senderName,body});
    const a=await send("Ada","Kanka kısa cevap yeter");
    const path="/api/workspaces/"+a.body.workspaceId;
    const decision=await send("Cem","Düzeltme: Toplantı perşembe 14.00, B204 salonu.");
    await send("Cem","Toplantıyı teyit eder misin?");
    const get=async()=>(await request("GET",path)).body.workspace;
    const action=path+"/memory/"+decision.body.messageId;
    assert.equal((await request("PUT","/api/workspaces/ws_ali/memory/"+decision.body.messageId,{state:"closed"})).status,400);
    await request("PUT",path+"/contact",{contact:"Ada"});
    await request("PUT",path+"/profile",{manualNotes:"Ada notu"});
    await request("PUT",path+"/contact",{contact:"Cem"});
    assert.equal((await get()).profile.manualNotes,"");
    await request("PUT",path+"/contact",{contact:"Ada"});
    assert.equal((await get()).profile.manualNotes,"Ada notu");
    await send("Ada","Artık detaylı yaz, acil değil.");
    const w=await get();
    assert.equal(w.profile.preferredLength,"detayli");
    assert.equal(w.profile.responseSpeed,"esnek");
    await request("PUT",action,{state:"pinned"});
    for(let i=0;i<2;i++)await request("PUT",action,{state:"task"});
    assert.equal((await get()).todos.length,1);
    assert.ok((await get()).memory.some((m:any)=>m.state==="pinned"));
    await send("Ada","Toplantıyı teyit eder misin?");
    const draft=(await request("POST",path+"/ai/draft")).body.draft;
    assert.match(draft,/perşembe 14.00/);
    assert.doesNotMatch(draft,/Ada notu/);
    await request("PUT",action,{state:"closed"});
    assert.doesNotMatch((await request("POST",path+"/ai/draft")).body.draft,/perşembe/);
  });
  it("Imports an export idempotently without changing the live unread window",async()=>{
    const group="Demo - Arşiv";
    const r=await request("POST","/api/whatsapp/ingest",{chatName:group,senderName:"Ada",body:"Canlı mesaj"});
    const path="/api/workspaces/"+r.body.workspaceId;
    const data=new FormData();
    data.set("self","Ben");
    data.set("group",group);
    data.set("chat",new Blob(["11.11.26 10:15 - Ada: Tasarımı onaylıyorum.\nİkinci satır\n[11.11.2026 10:20:12] Ben: Yarın göndereceğim."]),"chat.txt");
    assert.equal((await request("POST",path+"/archive",data)).body.count,2);
    assert.equal((await request("POST",path+"/archive",data)).body.count,0);
    const detail=(await request("GET",path)).body.workspace;
    assert.equal(detail.unreadCount,1);
    assert.equal(detail.lastInboundId,r.body.messageId);
    assert.equal(detail.messages[0].body,"Tasarımı onaylıyorum.\nİkinci satır");
    assert.equal(detail.messages[1].direction,"outbound");
    assert.equal((await request("POST",path+"/digest")).body.items[0].text,"Canlı mesaj");
    assert.equal((await request("POST",path+"/archive/digest")).body.count,1);
    await request("POST",path+"/read",{through:r.body.messageId});
    assert.equal((await request("GET",path)).body.workspace.unreadCount,0);
  });
  it("Queues a phone page on the first message and keeps archive rows out of unread counts",async()=>{
    const {syncDiscoveredGroups}=await import("../groups.js");
    const {getSettings,findGroupWorkspace,db:connection,getWorkspaceDetail}=await import("../db.js");
    const {rememberAnchor,storeRequestedPage}=await import("../archive.js");
    const jid="older@g.us",subject="Demo - Arşiv testi";
    syncDiscoveredGroups([{jid,subject}],getSettings());
    const id=findGroupWorkspace(jid,subject)!.id;
    const queued=await request("POST","/api/workspaces/"+id+"/history");
    assert.equal(queued.status,200);
    const record=(n:number,remoteJid=jid)=>({key:{id:"msg"+n,remoteJid,fromMe:false},messageTimestamp:1700000000+n,message:{conversation:"test"}});
    rememberAnchor(id,record(3));
    assert.equal(connection.prepare("SELECT requested FROM history_cursor WHERE workspace_id=?").get(id)?.requested,1);
    const page=[record(2),record(1),record(0,"different@g.us")];
    assert.equal(storeRequestedPage(id,jid,page,()=>"Deneme"),2);
    assert.equal(storeRequestedPage(id,jid,page,()=>"Deneme"),0);
    const w=getWorkspaceDetail(id)!;
    assert.equal(w.messages.length,2);
    assert.equal(w.unreadCount,0);
    assert.equal(w.lastInboundId,undefined);
    assert.equal(connection.prepare("SELECT stamp FROM history_cursor WHERE workspace_id=?").get(id)?.stamp,1700000001000);
  });
});
