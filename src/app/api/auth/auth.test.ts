import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetAllRateLimits } from "@/lib/rate-limit";
import { POST as loginPost } from "./login/route";
import { GET as pairGet, POST as pairPost } from "./pair/route";

const ORIG_ENV = { ...process.env };

beforeEach(() => {
  resetAllRateLimits();
  process.env.DATABASE_URL = "postgres://u:p@h/db";
  process.env.R2_ACCOUNT_ID = "acc";
  process.env.R2_ACCESS_KEY_ID = "key";
  process.env.R2_SECRET_ACCESS_KEY = "sec";
  process.env.R2_BUCKET_NAME = "bucket";
  process.env.R2_PUBLIC_URL = "https://cdn.example.com";
  process.env.NEXT_PUBLIC_R2_PUBLIC_URL = "https://cdn.example.com";
  process.env.SESSION_SECRET = "x".repeat(40);
  process.env.SENDER_PASSWORD = "mi-clave-segura";
  process.env.FRAME_PAIR_SECRET = "NAV2026";
});

afterEach(() => {
  process.env = { ...ORIG_ENV };
});

describe("auth routes", () => {
  it("POST /api/auth/login sets HttpOnly cerquica_sender cookie on valid password and rejects invalid", async () => {
    const bad = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      })
    );
    expect(bad.status).toBe(401);

    const ok = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "mi-clave-segura" }),
      })
    );
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("cerquica_sender=");
    expect(setCookie).toContain("HttpOnly");
  });

  it("GET /api/auth/pair validates secret, sets cerquica_frame cookie, and redirects to /marco without query param", async () => {
    const bad = await pairGet(new Request("http://localhost/api/auth/pair?pair=NOPE"));
    expect(bad.status).toBe(401);

    const ok = await pairGet(new Request("http://localhost/api/auth/pair?pair=NAV2026"));
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe("http://localhost/marco");
    expect(ok.headers.get("set-cookie") ?? "").toContain("cerquica_frame=");
  });

  it("POST /api/auth/pair pairs via JSON body", async () => {
    const ok = await pairPost(
      new Request("http://localhost/api/auth/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "NAV2026" }),
      })
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie") ?? "").toContain("cerquica_frame=");
  });
});
