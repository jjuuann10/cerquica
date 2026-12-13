import { describe, expect, it } from "vitest";
import { getPublicEnv, getServerEnv } from "./env";

const VALID_ENV: Record<string, string> = {
  DATABASE_URL: "postgres://user:pass@host/db?sslmode=require",
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "key123",
  R2_SECRET_ACCESS_KEY: "sec123",
  R2_BUCKET_NAME: "cerquica",
  R2_PUBLIC_URL: "https://media.example.com/",
  NEXT_PUBLIC_R2_PUBLIC_URL: "https://media.example.com/",
  SESSION_SECRET: "a".repeat(32),
  SENDER_PASSWORD: "secret-password",
  FRAME_PAIR_SECRET: "pair-123456",
};

describe("env validation", () => {
  it("parses valid required server env and strips trailing slash from R2_PUBLIC_URL", () => {
    const env = getServerEnv(VALID_ENV);
    expect(env.R2_PUBLIC_URL).toBe("https://media.example.com");
    expect(env.NEXT_PUBLIC_R2_PUBLIC_URL).toBe("https://media.example.com");
    expect(env.VAPID_PRIVATE_KEY).toBeUndefined();
  });

  it("throws when SESSION_SECRET is shorter than 32 chars or required keys are missing", () => {
    expect(() => getServerEnv({ ...VALID_ENV, SESSION_SECRET: "short" })).toThrow();
    expect(() => getServerEnv({})).toThrow();
  });

  it("parses public env gracefully even when optional values are empty", () => {
    const pub = getPublicEnv({ NEXT_PUBLIC_R2_PUBLIC_URL: "https://cdn.example.com/", NEXT_PUBLIC_VAPID_PUBLIC_KEY: "" });
    expect(pub.NEXT_PUBLIC_R2_PUBLIC_URL).toBe("https://cdn.example.com");
    expect(pub.NEXT_PUBLIC_VAPID_PUBLIC_KEY).toBeUndefined();
  });
});
