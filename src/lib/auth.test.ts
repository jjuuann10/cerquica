import { describe, expect, it } from "vitest";
import { constantTimeEquals, parseCookies, signSessionToken, verifySessionToken } from "./auth";

const SECRET = "s".repeat(40);

describe("auth crypto helpers", () => {
  it("parses malformed percent-encoded cookies without throwing URIError", () => {
    const parsed = parseCookies("broken=%E0%A4%A; cerquica_sender=valid.token");
    expect(parsed.cerquica_sender).toBe("valid.token");
    expect(parsed.broken).toBe("%E0%A4%A");
  });

  it("compares equal and mismatched-length strings safely without throwing", async () => {
    expect(await constantTimeEquals("secret123", "secret123")).toBe(true);
    expect(await constantTimeEquals("short", "much-longer-secret-string")).toBe(false);
    expect(await constantTimeEquals("", "non-empty")).toBe(false);
  });

  it("signs and verifies valid sender/frame tokens and rejects tampered or expired tokens", async () => {
    const now = 1_700_000_000;
    const token = await signSessionToken("sender", SECRET, 3600, now);

    expect(await verifySessionToken(token, ["sender"], SECRET, now + 100)).toEqual({ role: "sender" });
    expect(await verifySessionToken(token, ["frame"], SECRET, now + 100)).toBeNull();
    expect(await verifySessionToken(token, ["sender"], SECRET, now + 4000)).toBeNull();

    const [payload, sig] = token.split(".");
    const tampered = `${payload}.${sig.slice(0, -2)}aa`;
    expect(await verifySessionToken(tampered, ["sender"], SECRET, now + 100)).toBeNull();
    expect(await verifySessionToken(undefined, ["sender"], SECRET, now)).toBeNull();
  });
});
