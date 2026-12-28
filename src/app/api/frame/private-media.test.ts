import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { FRAME_COOKIE, SENDER_COOKIE, signSessionToken } from "@/lib/auth";
import { R2RangeNotSatisfiableError, type R2Service } from "@/lib/r2";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { GET as getMedia } from "../media/[...key]/route";
import { GET as getSync } from "./sync/route";

const SECRET = "m".repeat(40);
const ORIG_ENV = { ...process.env };
let frameCookie = "";
let senderCookie = "";
let repo: CerquicaRepository;
let getObjectMock: ReturnType<typeof vi.fn>;

function bytesStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  const token = await signSessionToken("frame", SECRET, 3600);
  frameCookie = `${FRAME_COOKIE}=${token}`;
  senderCookie = `${SENDER_COOKIE}=${await signSessionToken("sender", SECRET, 3600)}`;

  repo = createInMemoryRepository();
  getObjectMock = vi.fn(async (key: string, options?: { range?: string }) => {
    if (key.includes("missing")) return null;
    const payload = new TextEncoder().encode(`bytes:${key}`);
    if (options?.range) {
      if (options.range === "bytes=99999-3599998") {
        throw new R2RangeNotSatisfiableError();
      }
      const slice = payload.subarray(0, 5);
      return {
        body: bytesStream(slice),
        contentType: "video/mp4",
        contentLength: slice.byteLength,
        contentRange: `bytes 0-4/${payload.byteLength}`,
        etag: '"etag-1"',
        status: 206 as const,
      };
    }
    if (key.endsWith(".mov")) {
      return {
        body: bytesStream(payload),
        contentType: "video/quicktime",
        contentLength: payload.byteLength,
        status: 200 as const,
      };
    }
    return {
      body: bytesStream(payload),
      contentType: "image/webp",
      contentLength: payload.byteLength,
      etag: '"etag-1"',
      status: 200 as const,
    };
  });
  const r2: R2Service = {
    createPresignedUpload: vi.fn(),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://signed.r2.example/${key}?sig=abc`),
    getObject: getObjectMock,
    readSyncVersion: vi.fn(async () => ({ version: 9, latestMemoryId: null, updatedAt: "2026-12-25T10:00:00Z" })),
    publishSyncVersion: vi.fn(async () => {}),
    deleteKeys: vi.fn(async () => {}),
  };
  setRuntimeForTests({ repo, r2 });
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

    const svgDenied = await getMedia(
      new Request("http://localhost/api/media/media/xss.svg", { headers: { cookie: frameCookie } }),
      { params: Promise.resolve({ key: ["media", "xss.svg"] }) }
    );
    expect(svgDenied.status).toBe(400);
  });

  it("streams authenticated /api/media requests directly from R2 (bypassing ISP R2 blocks) and denies other frame's media with 403", async () => {
    await repo.createMemory({
      type: "photo",
      mediaKey: "media/5ce4a37f-5e43-4d2e-b32f-198be771f254.webp",
      mimeType: "image/webp",
    });

    const { frame: secondFrame } = await repo.createFrame({ name: "Pareja" });
    await repo.createMemory({
      frameId: secondFrame.id,
      type: "photo",
      mediaKey: "media/other-frame-photo.webp",
      mimeType: "image/webp",
    });

    const validKey = ["media", "5ce4a37f-5e43-4d2e-b32f-198be771f254.webp"];
    const mRes = await getMedia(
      new Request("http://localhost/api/media/media/5ce4a37f-5e43-4d2e-b32f-198be771f254.webp", {
        headers: { cookie: frameCookie },
      }),
      { params: Promise.resolve({ key: validKey }) }
    );
    expect(mRes.status).toBe(200);
    expect(mRes.headers.get("content-type")).toBe("image/webp");
    expect(mRes.headers.get("cache-control")).toContain("private");
    expect(mRes.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(mRes.headers.get("accept-ranges")).toBe("bytes");
    expect(await mRes.text()).toBe("bytes:media/5ce4a37f-5e43-4d2e-b32f-198be771f254.webp");

    // Default frame must NOT access secondFrame's media
    const crossFrameRes = await getMedia(
      new Request("http://localhost/api/media/media/other-frame-photo.webp", {
        headers: { cookie: frameCookie },
      }),
      { params: Promise.resolve({ key: ["media", "other-frame-photo.webp"] }) }
    );
    expect(crossFrameRes.status).toBe(403);

    // Sender can access any frame's media
    const senderRes = await getMedia(
      new Request("http://localhost/api/media/media/other-frame-photo.webp", {
        headers: { cookie: senderCookie },
      }),
      { params: Promise.resolve({ key: ["media", "other-frame-photo.webp"] }) }
    );
    expect(senderRes.status).toBe(200);
    expect(await senderRes.text()).toBe("bytes:media/other-frame-photo.webp");

    // Video Range requests are clamped to safe chunk sizes and return 206 Partial Content
    await repo.createMemory({
      type: "video",
      mediaKey: "media/clip-123.mp4",
      mimeType: "video/mp4",
    });
    const rangeRes = await getMedia(
      new Request("http://localhost/api/media/media/clip-123.mp4", {
        headers: { cookie: frameCookie, range: "bytes=0-" },
      }),
      { params: Promise.resolve({ key: ["media", "clip-123.mp4"] }) }
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-range")).toMatch(/^bytes 0-4\//);
    expect(getObjectMock).toHaveBeenCalledWith("media/clip-123.mp4", { range: "bytes=0-3499999" });

    // Missing object returns 404
    const missingRes = await getMedia(
      new Request("http://localhost/api/media/media/missing-file.jpg", {
        headers: { cookie: senderCookie },
      }),
      { params: Promise.resolve({ key: ["media", "missing-file.jpg"] }) }
    );
    expect(missingRes.status).toBe(404);

    // Invalid range returns 416
    const badRangeRes = await getMedia(
      new Request("http://localhost/api/media/media/clip-123.mp4", {
        headers: { cookie: frameCookie, range: "bytes=99999-" },
      }),
      { params: Promise.resolve({ key: ["media", "clip-123.mp4"] }) }
    );
    expect(badRangeRes.status).toBe(416);

    // QuickTime .mov is normalized to video/mp4 on Android/Chrome but kept as video/quicktime on Safari
    await repo.createMemory({
      type: "video",
      mediaKey: "media/iphone-clip.mov",
      mimeType: "video/quicktime",
    });
    const androidMov = await getMedia(
      new Request("http://localhost/api/media/media/iphone-clip.mov", {
        headers: {
          cookie: frameCookie,
          "user-agent": "Mozilla/5.0 (Linux; Android 13; RMX3151) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
        },
      }),
      { params: Promise.resolve({ key: ["media", "iphone-clip.mov"] }) }
    );
    expect(androidMov.status).toBe(200);
    expect(androidMov.headers.get("content-type")).toBe("video/mp4");

    const safariMov = await getMedia(
      new Request("http://localhost/api/media/media/iphone-clip.mov", {
        headers: {
          cookie: frameCookie,
          "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
        },
      }),
      { params: Promise.resolve({ key: ["media", "iphone-clip.mov"] }) }
    );
    expect(safariMov.status).toBe(200);
    expect(safariMov.headers.get("content-type")).toBe("video/quicktime");

    const sRes = await getSync(new Request("http://localhost/api/frame/sync", { headers: { cookie: frameCookie } }));
    expect(sRes.status).toBe(200);
    const json = (await sRes.json()) as { version: number };
    expect(json.version).toBe(9);
  });
});
