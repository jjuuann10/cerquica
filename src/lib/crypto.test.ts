import { describe, expect, it } from "vitest";
import { decryptJsonSecret, encryptJsonSecret, hashPassword, verifyPassword } from "./crypto";

describe("crypto helpers", () => {
  it("hashes and verifies passwords with scrypt and rejects wrong passwords", async () => {
    const hash = await hashPassword("mi-clave-super-segura");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("mi-clave-super-segura", hash)).toBe(true);
    expect(await verifyPassword("otra-clave", hash)).toBe(false);
    expect(await verifyPassword("mi-clave-super-segura", "invalid")).toBe(false);
  });

  it("encrypts and decrypts JSON secrets with AES-256-GCM and rejects tampering or wrong keys", () => {
    const secret = "s".repeat(40);
    const payload = {
      accountId: "acc123",
      bucketName: "mi-bucket",
      accessKeyId: "ak_123",
      secretAccessKey: "sk_456",
    };

    const enc = encryptJsonSecret(payload, secret);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain("sk_456");

    expect(decryptJsonSecret(enc, secret)).toEqual(payload);
    expect(decryptJsonSecret(enc, "wrong-secret")).toBeNull();
    expect(decryptJsonSecret(`${enc}tampered`, secret)).toBeNull();
  });
});
