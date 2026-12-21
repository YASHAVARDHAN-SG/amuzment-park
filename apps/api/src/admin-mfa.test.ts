import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpCode,
  getTotpEncryptionKey,
  verifyTotp
} from "./admin-mfa.js";

test("TOTP generation matches the RFC 6238 SHA-1 test vector", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(generateTotpCode(secret, 1), "287082");
  assert.equal(verifyTotp(secret, "287082", 59_000), 1);
  assert.equal(verifyTotp(secret, "287083", 59_000), null);
});

test("encrypted TOTP secrets are authenticated and bound to their account", () => {
  const key = randomBytes(32);
  const secret = "JBSWY3DPEHPK3PXP";
  const encrypted = encryptTotpSecret(secret, "user-1", key);

  assert.notEqual(encrypted, secret);
  assert.equal(decryptTotpSecret(encrypted, "user-1", key), secret);
  assert.throws(() => decryptTotpSecret(encrypted, "user-2", key));
  assert.throws(() => decryptTotpSecret(encrypted, "user-1", randomBytes(32)));
});

test("the configured encryption key must decode to exactly 32 bytes", () => {
  assert.equal(getTotpEncryptionKey(randomBytes(32).toString("base64"))?.length, 32);
  assert.equal(getTotpEncryptionKey(undefined), undefined);
  assert.throws(() => getTotpEncryptionKey("not-a-key"));
});
