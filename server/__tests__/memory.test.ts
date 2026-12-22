import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMemory, draftEvidence, confirmation } from "../memory.js";
import { customerMessages, inferPreferences } from "../ai.js";
import type { Message } from "../../shared/types.js";

function msg(id: string, body: string, name = "Ada"): Message {
  return {
    id,
    workspaceId: "x",
    senderName: name,
    direction: "inbound",
    body,
    aiGenerated: false,
    sentAt: "2026-12-22T13:00:00Z",
  };
}

test("A pinned instruction survives long chats and a failed send never becomes a promise", () => {
  const messages = [
    msg("first", "Ortaya çıkan tüm belgeler Türkçe olsun."),
    ...Array.from({ length: 300 }, (_, i) => msg(String(i), "Hazır mı?")),
    { ...msg("failed", "Yarın göndereceğim."), direction: "outbound" as const },
  ];
  const memory = buildMemory(messages, [
    { message_id: "first", state: "pinned" },
    { message_id: "failed", state: "failed" },
  ]);
  assert.equal(memory.length, 301);
  assert.equal(draftEvidence(memory, messages)[0].text, messages[0].body);
  assert.ok(!memory.some((i) => i.messageId === "failed"));
});

test("Does not infer a preference from similarly named participants", () => {
  const messages = [
    msg("a", "Acil", "Ada A"),
    msg("b", "Müsait olunca", "Ada B"),
  ];
  assert.deepEqual(customerMessages("Ada", messages), []);
  const profile = inferPreferences("x", "Ada", messages);
  assert.equal(profile.responseSpeed, "esnek");
});

test("A later change wins over a pinned decision in a confirmation", () => {
  const messages = [
    msg("old", "Toplantı salı onaylandı."),
    msg("new", "Düzeltme: Toplantı cuma."),
    msg("question", "Toplantı hangi gün?"),
  ];
  const answer = confirmation(
    messages,
    buildMemory(messages, [{ message_id: "old", state: "pinned" }]),
    false,
  );
  assert.match(answer!, /cuma/);
  assert.doesNotMatch(answer!, /salı/);
});
