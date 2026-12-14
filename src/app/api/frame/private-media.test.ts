import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository } from "@/db/repository";
import { FRAME_COOKIE, signSessionToken } from "@/lib/auth";
import type { R2Service } from "@/lib/r2";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { GET as getMedia } from "../media/[...key]/route";
import { GET as getSync } from "./sync/route";

const SECRET = "m".repeat(40);
const ORIG_ENV = { ...process.env };
let frameCookie = "";

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  const token = await signSessionToken("frame", SECRET, 3600);
  frameCookie = `${FRAME_COOKIE}=${token}`;

  const r2: R2Service = {
    createPresignedUpload: vi.fn(),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://signed.r2.example/${key}?sig=abc`),
    readSyncVersion: vi.fn(async () => ({ version: 9, latestMemoryId: null, updatedAt: "2026-12-25T10:00:00Z" })),
    publishSyncVersion: vi.fn(async () => {}),
    deleteKeys: vi.fn(async () => {}),
  };
  setRuntimeForTests({ repo: createInMemoryRepository(), r2 });
});

afterEach(() => {
  resetRuntimeForTests();
  process.env = { ...ORIG_ENV };
});

describe("private R2 media & sync endpoints", () => {
  it("blocks unauthenticated requests to /api/media and /api/frame/sync with 401", async () => {
    const mRes = await getMedia(new Request("http://localhost/api/media/media/1234.webp"), {
      params: Promise.resolve({ key: ["media", "1234.webp"] }),
    });
    expect(mRes.status).toBe(401);

    const sRes = await getSync(new Request("http://localhost/api/frame/sync"));
    expect(sRes.status).toBe(401);
  });

  it("rejects path traversal and disallowed keys on /api/media with 400", async () => {
    const bad = await getMedia(
      new Request("http://localhost/api/media/sync/version.json", { headers: { cookie: frameCookie } }),
      { params: Promise.resolve({ key: ["sync", "version.json"] }) }
    );
    expect(bad.status).toBe(400);

    const traversal = await getMedia(
      new Request("http://localhost/api/media/media/../secret.txt", { headers: { cookie: frameCookie } }),
      { params: Promise.resolve({ key: ["media", "..", "secret.txt"] }) }
    );
    expect(traversal.status).toBe(400);
  });

  it("redirects authenticated /api/media requests to short-lived presigned R2 URL and serves /api/frame/sync from R2", async () => {
    const validKey = ["media", "5ce4a37f-5e43-4d2e-b32f-198be771f254.webp"];
    const mRes = await getMedia(
      new Request("http://localhost/api/media/media/5ce4a37f-5e43-4d2e-b32f-198be771f254.webp", {
        headers: { cookie: frameCookie },
      }),
      { params: Promise.resolve({ key: validKey }) }
    );
    expect(mRes.status).toBe(302);
    expect(mRes.headers.get("location")).toContain("https://signed.r2.example/media/5ce4a37f-5e43-4d2e-b32f-198be771f254.webp");
    expect(mRes.headers.get("cache-control")).toContain("no-store");

    const sRes = await getSync(new Request("http://localhost/api/frame/sync", { headers: { cookie: frameCookie } }));
    expect(sRes.status).toBe(200);
    const json = (await sRes.json()) as { version: number };
    expect(json.version).toBe(9);
  });
});
