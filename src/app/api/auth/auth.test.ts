import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { verifySessionToken } from "@/lib/auth";
import type { R2Service } from "@/lib/r2";
import { resetAllRateLimits } from "@/lib/rate-limit";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { POST as loginPost } from "./login/route";
import { GET as pairGet, POST as pairPost } from "./pair/route";

const ORIG_ENV = { ...process.env };
let repo: CerquicaRepository;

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

  repo = createInMemoryRepository();
  const r2: R2Service = {
    createPresignedUpload: vi.fn(),
    createPresignedReadUrl: vi.fn(),
    readSyncVersion: vi.fn(),
    publishSyncVersion: vi.fn(),
    deleteKeys: vi.fn(),
  };
  setRuntimeForTests({ repo, r2 });
});

afterEach(() => {
  resetRuntimeForTests();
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

  it("POST /api/auth/pair pairs via JSON body and supports secondary frame pair codes", async () => {
    const ok = await pairPost(
      new Request("http://localhost/api/auth/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "NAV2026" }),
      })
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie") ?? "").toContain("cerquica_frame=");

    const { frame } = await repo.createFrame({ name: "Pareja", pairCode: "PAREJA-99" });
    const secondary = await pairPost(
      new Request("http://localhost/api/auth/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "PAREJA-99" }),
      })
    );
    expect(secondary.status).toBe(200);
    const cookieHeader = secondary.headers.get("set-cookie") ?? "";
    const tokenMatch = /cerquica_frame=([^;]+)/.exec(cookieHeader);
    expect(tokenMatch).not.toBeNull();
    const verified = await verifySessionToken(tokenMatch?.[1], ["frame"], process.env.SESSION_SECRET!);
    expect(verified?.frameId).toBe(frame.id);
  });
});
