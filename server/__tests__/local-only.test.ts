import assert from "node:assert/strict";
import { it } from "node:test";
import { fromThisComputer } from "../local-only.js";

it("serves only pages opened on this computer", () => {
  assert.ok(fromThisComputer({ host: "localhost:3420" }));
  assert.ok(fromThisComputer({ host: "127.0.0.1:3420", origin: "http://127.0.0.1:3420" }));
  assert.ok(fromThisComputer({ host: "[::1]:3420", origin: "http://localhost:3421" }));
});

it("turns away other sites, also when their name points to this computer", () => {
  assert.ok(!fromThisComputer({}));
  assert.ok(!fromThisComputer({ host: "baska-site.example:3420" }));
  assert.ok(!fromThisComputer({ host: "localhost.baska-site.example" }));
  assert.ok(!fromThisComputer({ host: "localhost:3420", origin: "https://baska-site.example" }));
  assert.ok(!fromThisComputer({ host: "localhost:3420", origin: "null" }));
});
