import { describe, expect, it } from "vitest";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp, resetAllRateLimits } from "./rate-limit";

describe("auth rate limiter", () => {
  it("blocks after 5 failed attempts within 15 minutes and resets after window or success", () => {
    resetAllRateLimits();
    const base = 1_700_000_000_000;
    const key = "login:1.2.3.4";

    for (let i = 0; i < 5; i++) {
      expect(checkAuthRateLimit(key, { maxAttempts: 5, windowMs: 15 * 60_000, now: base + i * 1000 }).allowed).toBe(
        true
      );
    }

    const blocked = checkAuthRateLimit(key, { maxAttempts: 5, windowMs: 15 * 60_000, now: base + 10_000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);

    // After window passes, allowed again
    expect(
      checkAuthRateLimit(key, { maxAttempts: 5, windowMs: 15 * 60_000, now: base + 16 * 60_000 }).allowed
    ).toBe(true);

    // Explicit clear works
    clearAuthRateLimit(key);
    expect(checkAuthRateLimit(key, { maxAttempts: 5, windowMs: 15 * 60_000, now: base + 16 * 60_000 }).allowed).toBe(
      true
    );
  });

  it("prefers x-vercel-forwarded-for over spoofable x-forwarded-for", () => {
    const req = new Request("http://localhost/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.1.1.1",
        "x-vercel-forwarded-for": "203.0.113.42, 10.0.0.1",
      },
    });
    expect(getClientIp(req)).toBe("203.0.113.42");
  });
});
