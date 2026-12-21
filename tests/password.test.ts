import { expect, test } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password.js";

test("accepts the right password and rejects a wrong one", async () => {
  const stored = await hashPassword("correct horse");
  expect(await verifyPassword("correct horse", stored)).toBe(true);
  expect(await verifyPassword("wrong horse", stored)).toBe(false);
});

test("salts each hash and never contains the password", async () => {
  const [a, b] = await Promise.all([hashPassword("same"), hashPassword("same")]);
  expect(a).not.toBe(b);
  expect(a).not.toContain("same");
});

test("rejects a malformed stored hash", async () => {
  expect(await verifyPassword("x", "")).toBe(false);
  expect(await verifyPassword("x", "scrypt$32768$8$3$c2FsdA$c2hvcnQ")).toBe(false);
});
