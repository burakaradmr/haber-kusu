import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import {
  clearEvolutionGroupCache,
  evolutionListGroups,
  evolutionSendText,
  extractEvolutionMessage,
  isEvolutionWebhookPayload,
} from "../evolution.js";

describe("Evolution API helpers", () => {
  it("detects Evolution webhook payloads vs simple ingest payloads", () => {
    assert.equal(
      isEvolutionWebhookPayload({ event: "messages.upsert", data: { key: { remoteJid: "a@g.us" } } }),
      true
    );
    assert.equal(isEvolutionWebhookPayload({ data: { key: { remoteJid: "a@g.us" } } }), true);
    assert.equal(
      isEvolutionWebhookPayload({ chatName: "ABC - Burak", senderName: "Burak", body: "Selam" }),
      false
    );
    assert.equal(isEvolutionWebhookPayload(null), false);
  });

  it("extracts plain, extended, image, and document messages", () => {
    const baseKey = { remoteJid: "1203@g.us", fromMe: false, id: "M1", participant: "90555@s.whatsapp.net" };

    const plain = extractEvolutionMessage({
      event: "messages.upsert",
      data: {
        key: baseKey,
        pushName: "Ayşe",
        message: { conversation: "  Merhaba dünya  " },
        messageTimestamp: 1766000000,
      },
    });
    assert.equal(plain.kind, "message");
    if (plain.kind === "message") {
      assert.equal(plain.message.jid, "1203@g.us");
      assert.equal(plain.message.senderName, "Ayşe");
      assert.equal(plain.message.body, "Merhaba dünya");
      assert.equal(plain.message.timestamp, new Date(1766000000 * 1000).toISOString());
      assert.equal(plain.message.messageId, "M1");
    }

    const extended = extractEvolutionMessage({
      event: "messages.upsert",
      data: {
        key: baseKey,
        pushName: "",
        message: { extendedTextMessage: { text: "Uzatılmış metin" } },
      },
    });
    assert.equal(extended.kind, "message");
    if (extended.kind === "message") {
      assert.equal(extended.message.body, "Uzatılmış metin");
      assert.equal(extended.message.senderName, "90555");
    }

    const image = extractEvolutionMessage({
      data: { key: baseKey, message: { imageMessage: { caption: "Ürün fotoğrafı" } } },
    });
    assert.equal(image.kind, "message");
    if (image.kind === "message") assert.equal(image.message.body, "[Görsel] Ürün fotoğrafı");

    const document = extractEvolutionMessage({
      data: { key: baseKey, message: { documentMessage: { fileName: "teklif.pdf" } } },
    });
    assert.equal(document.kind, "message");
    if (document.kind === "message") assert.equal(document.message.body, "[Dosya] teklif.pdf");
  });

  it("ignores non-message events, self echoes, status broadcasts, and empty messages", () => {
    const cases = [
      { event: "connection.update", data: { state: "open" } },
      {
        event: "messages.upsert",
        data: { key: { remoteJid: "a@g.us", fromMe: true }, message: { conversation: "x" } },
      },
      {
        event: "messages.upsert",
        data: { key: { remoteJid: "status@broadcast" }, message: { conversation: "x" } },
      },
      {
        event: "messages.upsert",
        data: { key: { remoteJid: "a@g.us" }, message: {} },
      },
    ];
    for (const payload of cases) {
      const parsed = extractEvolutionMessage(payload);
      assert.equal(parsed.kind, "ignored", JSON.stringify(payload));
    }
  });

  it("validates configuration before sending", async () => {
    const missing = await evolutionSendText(
      { evolutionBaseUrl: "", evolutionInstance: "", evolutionApiKey: "" },
      "90555@s.whatsapp.net",
      "Selam"
    );
    assert.equal(missing.ok, false);
    assert.match(missing.error || "", /ayarlanmamış/);

    const badUrl = await evolutionSendText(
      { evolutionBaseUrl: "ftp://example.com", evolutionInstance: "x", evolutionApiKey: "" },
      "90555@s.whatsapp.net",
      "Selam"
    );
    assert.equal(badUrl.ok, false);
    assert.match(badUrl.error || "", /http/);
  });

  it("lists groups, caches them, and refreshes when asked", async () => {
    clearEvolutionGroupCache();
    let requests = 0;
    const mock = http.createServer((req, res) => {
      requests++;
      if (req.headers.apikey !== "secret") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          groups: [{ id: "1@g.us", subject: "ABC - Bir", size: 3 }, { jid: "2@g.us", name: "Aile" }],
        })
      );
    });
    mock.listen(0, "127.0.0.1");
    await once(mock, "listening");
    const address = mock.address();
    assert.ok(address && typeof address === "object");
    const url = `http://127.0.0.1:${address.port}`;
    try {
      const cfg = { evolutionBaseUrl: url, evolutionInstance: "demo", evolutionApiKey: "secret" };
      const first = await evolutionListGroups(cfg);
      assert.equal(first.length, 2);
      assert.deepEqual(first[0], { jid: "1@g.us", subject: "ABC - Bir", participantCount: 3 });
      assert.equal(first[1].subject, "Aile");
      assert.equal(requests, 1);

      await evolutionListGroups(cfg);
      assert.equal(requests, 1, "second call should come from cache");

      await evolutionListGroups(cfg, { fresh: true });
      assert.equal(requests, 2);
    } finally {
      clearEvolutionGroupCache();
      await new Promise<void>((resolve) => {
        mock.close(() => resolve());
        mock.closeAllConnections?.();
      });
    }
  });
});