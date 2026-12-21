import assert from "node:assert/strict";
import { test } from "node:test";
import {
  entryValidationSchema,
  inviteAcceptSchema,
  inviteCreateSchema,
  parseWebOrigins,
  recordAudit
} from "./index.js";

test("security allowlist parses comma-separated browser origins", () => {
  assert.deepEqual(
    parseWebOrigins(" https://park.example.com, http://localhost:5500 "),
    ["https://park.example.com", "http://localhost:5500"]
  );
  assert.deepEqual(parseWebOrigins("not a url"), ["http://localhost:5500"]);
});

test("operator invitation and entry routes validate contract-shaped inputs", () => {
  assert.equal(inviteCreateSchema.safeParse({
    name: "Taylor Operator",
    email: "TAYLOR@example.com"
  }).success, true);
  assert.equal(inviteCreateSchema.safeParse({ name: "X", email: "bad" }).success, false);
  assert.equal(inviteAcceptSchema.safeParse({
    inviteToken: "a".repeat(32),
    password: "valid-password"
  }).success, true);
  assert.equal(inviteAcceptSchema.safeParse({
    inviteToken: "short",
    password: "short"
  }).success, false);
  assert.equal(entryValidationSchema.safeParse({
    token: "11111111-1111-4111-8111-111111111111"
  }).success, true);
});

test("audit records use the schema fields and never include a token", async () => {
  let captured: { text: string; values: readonly unknown[] } | undefined;
  await recordAudit({
    async query(text, values) {
      captured = { text, values: values ?? [] };
      return { rows: [], rowCount: 1 };
    }
  }, {
    actorUserId: "actor-id",
    action: "operator.invitation.created",
    entityType: "operator_invitation",
    entityId: "invitation-id",
    details: { email: "operator@example.com" },
    requestId: "request-1",
    ipAddress: "127.0.0.1"
  });

  assert.match(captured?.text ?? "", /INSERT INTO audit_logs/);
  assert.equal(captured?.values[2], "operator.invitation.created");
  assert.equal(captured?.values[3], "operator_invitation");
  assert.equal((captured?.values[5] as string).includes("token"), false);
});
