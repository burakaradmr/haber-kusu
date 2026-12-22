import { test } from "node:test";
import assert from "node:assert/strict";
import { passesFilter, type ChatFilter } from "../../shared/chat-filter.js";

const NOW = new Date(2026, 11, 23, 12, 0);
const at = (days: number, hour = 9) => new Date(2026, 11, 23 - days, hour).toISOString();
const chat = (over: object = {}) => ({ id: "a", lastMessageAt: at(0), unreadCount: 0, whatsappJid: "1@s.whatsapp.net", important: false, markedCount: 0, openTodoCount: 0, ...over });
const ok = (f: ChatFilter, over: object = {}, around: { folder?: string; waiting: boolean } = { waiting: false }) => passesFilter(chat(over), f, around, NOW);

test("An empty filter hides nothing", () => {
  assert.equal(ok({}), true);
  assert.equal(ok({ last: undefined, mark: undefined }, { lastMessageAt: null }), true);
});

test("Last message counts whole days, and 'older' is exactly what the last 30 days leave out", () => {
  assert.deepEqual([ok({ last: "today" }, { lastMessageAt: at(0, 0) }), ok({ last: "today" }, { lastMessageAt: at(1, 23) })], [true, false]);
  assert.deepEqual([ok({ last: "week" }, { lastMessageAt: at(6) }), ok({ last: "week" }, { lastMessageAt: at(7) })], [true, false]);
  for (const lastMessageAt of [at(0), at(29), at(30), at(400), null]) assert.notEqual(ok({ last: "month" }, { lastMessageAt }), ok({ last: "old" }, { lastMessageAt }));
});

test("Folder, read state, reply state, kind and marks each pick their own chats, and together all must fit", () => {
  const inside = { folder: "abc", waiting: true };
  assert.deepEqual([ok({ folder: "abc" }, {}, inside), ok({ folder: "baska" }, {}, inside), ok({ folder: "none" }, {}, inside), ok({ folder: "none" })], [true, false, false, true]);
  assert.deepEqual([ok({ read: "unread" }, { unreadCount: 2 }), ok({ read: "read" }, { unreadCount: 2 }), ok({ read: "read" })], [true, false, true]);
  assert.deepEqual([ok({ reply: "waiting" }, {}, inside), ok({ reply: "done" }, {}, inside), ok({ reply: "done" })], [true, false, true]);
  assert.deepEqual([ok({ type: "group" }, { whatsappJid: "1@g.us" }), ok({ type: "person" }, { whatsappJid: "1@g.us" }), ok({ type: "person" })], [true, false, true]);
  assert.deepEqual([ok({ mark: "star" }, { important: true }), ok({ mark: "marked" }, { markedCount: 1 }), ok({ mark: "todo" }, { openTodoCount: 1 }), ok({ mark: "todo" }, { important: true })], [true, true, true, false]);
  assert.deepEqual([ok({ read: "unread", type: "group" }, { unreadCount: 1 }), ok({ read: "unread", type: "group" }, { unreadCount: 1, whatsappJid: "1@g.us" })], [false, true]);
});
