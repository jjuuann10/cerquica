import { describe, expect, it } from "vitest";
import { checkAuthRateLimit, clearAuthRateLimit, resetAllRateLimits } from "./rate-limit";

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
});
