import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { SENDER_COOKIE, signSessionToken } from "@/lib/auth";
import type { R2Service } from "@/lib/r2";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { GET as getFrames, POST as postFrame } from "./frames/route";
import { POST as postFrameReload } from "./frames/[id]/reload/route";
import { DELETE as deleteFrame } from "./frames/[id]/route";
import { GET as getMemories, POST as postMemory } from "./memories/route";
import { DELETE as deleteMemory, PATCH as patchMemory } from "./memories/[id]/route";
import { PATCH as patchSettings } from "./settings/route";
import { GET as getStorage } from "./storage/route";
import { PUT as putUploadChunk } from "./upload-chunk/route";
import { POST as postUploadComplete } from "./upload-complete/route";
import { PUT as putUploadProxy } from "./upload-proxy/route";
import { POST as postUploadUrl } from "./upload-url/route";

const SECRET = "z".repeat(40);
const ORIG_ENV = { ...process.env };

let senderCookieHeader = "";
let repo: CerquicaRepository;
let publishSyncVersion: ReturnType<typeof vi.fn>;
let deleteKeys: ReturnType<typeof vi.fn>;
let putObject: ReturnType<typeof vi.fn>;
let objectStore: Map<string, Uint8Array>;

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  process.env.SENDER_PASSWORD = "pw";
  process.env.FRAME_PAIR_SECRET = "pair";
  const token = await signSessionToken("sender", SECRET, 3600);
  senderCookieHeader = `${SENDER_COOKIE}=${token}`;

  repo = createInMemoryRepository();
  publishSyncVersion = vi.fn(async () => {});
  objectStore = new Map();
  deleteKeys = vi.fn(async (keys: string[]) => {
    for (const k of keys) objectStore.delete(k);
  });
  putObject = vi.fn(async (key: string, bytes: Uint8Array) => {
    objectStore.set(key, new Uint8Array(bytes));
  });
  const r2: R2Service = {
    createPresignedUpload: vi.fn(async (input) => ({
      uploadUrl: "https://r2.example/put-media",
      key: `media/fake.${input.kind === "photo" ? "webp" : "mp4"}`,
      cacheControl: "public, max-age=31536000, immutable",
      thumbUploadUrl: input.includeThumb ? "https://r2.example/put-thumb" : undefined,
      thumbKey: input.includeThumb ? "thumbs/fake.jpg" : undefined,
    })),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://r2.example/${key}`),
    getObjectBuffer: vi.fn(async (key: string) => objectStore.get(key) ?? null),
    putObject,
    readSyncVersion: vi.fn(async () => null),
    publishSyncVersion,
    deleteKeys,
  };
  setRuntimeForTests({
    repo,
    r2,
    geocode: vi.fn(async (q: string) => [{ name: q, label: `${q}, País`, lat: 50.06, lon: 19.94 }]),
  });
});

afterEach(() => {
  resetRuntimeForTests();
  process.env = { ...ORIG_ENV };
});

describe("sender API routes", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const res = await getMemories(new Request("http://localhost/api/sender/memories"));
    expect(res.status).toBe(401);
  });

  it("issues presigned upload URLs and rejects invalid upload payloads", async () => {
    const ok = await postUploadUrl(
      new Request("http://localhost/api/sender/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ kind: "photo", mimeType: "image/webp", sizeBytes: 120000, includeThumb: true }),
      })
    );
    expect(ok.status).toBe(200);
    const data = (await ok.json()) as { key: string; thumbKey: string; uploadUrl: string; thumbUploadUrl: string };
    expect(data.key).toMatch(/^media\//);
    expect(data.thumbKey).toMatch(/^thumbs\//);
    expect(data.uploadUrl).toMatch(/^\/api\/sender\/upload-proxy\?token=/);
    expect(data.thumbUploadUrl).toMatch(/^\/api\/sender\/upload-proxy\?token=/);

    // Proxy upload succeeds with valid WebP magic bytes and rejects forged payloads or tampered tokens
    const validWebp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    ]);
    const proxyRes = await putUploadProxy(
      new Request(`http://localhost${data.uploadUrl}`, {
        method: "PUT",
        headers: { "Content-Type": "image/webp", cookie: senderCookieHeader },
        body: validWebp,
      })
    );
    expect(proxyRes.status).toBe(200);
    expect(putObject).toHaveBeenCalledWith(data.key, expect.any(Uint8Array), "image/webp", expect.any(String));

    const forgedHtmlRes = await putUploadProxy(
      new Request(`http://localhost${data.uploadUrl}`, {
        method: "PUT",
        headers: { "Content-Type": "image/webp", cookie: senderCookieHeader },
        body: new TextEncoder().encode("<html><script>alert(1)</script></html>"),
      })
    );
    expect(forgedHtmlRes.status).toBe(400);

    const badProxyRes = await putUploadProxy(
      new Request("http://localhost/api/sender/upload-proxy?token=tampered.sig", {
        method: "PUT",
        headers: { "Content-Type": "image/webp", cookie: senderCookieHeader },
        body: validWebp,
      })
    );
    expect(badProxyRes.status).toBe(400);

    // 1080p videos between 4 MB and 36 MB use chunked server-assembled Vercel proxy (immune to ISP R2 blocks)
    const medVideoRes = await postUploadUrl(
      new Request("http://localhost/api/sender/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ kind: "video", mimeType: "video/mp4", sizeBytes: 5 * 1024 * 1024, includeThumb: false }),
      })
    );
    expect(medVideoRes.status).toBe(200);
    const medData = (await medVideoRes.json()) as {
      key: string;
      chunkedUpload?: { chunkUrl: string; completeUrl: string; chunkCount: number; chunkSizeBytes: number };
    };
    expect(medData.chunkedUpload?.chunkCount).toBe(2);

    // Minimal valid ISO-BMFF (MP4) header split across two chunks: ....ftyp + isom
    const c0 = await putUploadChunk(
      new Request(`http://localhost${medData.chunkedUpload!.chunkUrl}&index=0`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", cookie: senderCookieHeader },
        body: new Uint8Array([0x00, 0x00, 0x00, 0x10, 0x66, 0x74]),
      })
    );
    expect(c0.status).toBe(200);
    const c1 = await putUploadChunk(
      new Request(`http://localhost${medData.chunkedUpload!.chunkUrl}&index=1`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", cookie: senderCookieHeader },
        body: new Uint8Array([0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]),
      })
    );
    expect(c1.status).toBe(200);

    const comp = await postUploadComplete(
      new Request(`http://localhost${medData.chunkedUpload!.completeUrl}`, {
        method: "POST",
        headers: { cookie: senderCookieHeader },
      })
    );
    expect(comp.status).toBe(200);
    expect(Array.from(objectStore.get(medData.key) ?? [])).toEqual([
      0x00, 0x00, 0x00, 0x10, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]);

    // Huge videos > 36 MB keep direct R2 presigned URL
    const hugeVideoRes = await postUploadUrl(
      new Request("http://localhost/api/sender/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ kind: "video", mimeType: "video/mp4", sizeBytes: 50 * 1024 * 1024, includeThumb: false }),
      })
    );
    expect(hugeVideoRes.status).toBe(200);
    const hugeData = (await hugeVideoRes.json()) as { uploadUrl: string; chunkedUpload?: unknown };
    expect(hugeData.uploadUrl).toBe("https://r2.example/put-media");
    expect(hugeData.chunkedUpload).toBeUndefined();

    const bad = await postUploadUrl(
      new Request("http://localhost/api/sender/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ kind: "video", mimeType: "video/mp4", sizeBytes: 200 * 1024 * 1024, includeThumb: false }),
      })
    );
    expect(bad.status).toBe(400);
  });

  it("creates, edits, and deletes memories while publishing sync/version.json (resilient to R2 delete errors)", async () => {
    const createRes = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({
          type: "photo",
          caption: "Primera foto",
          location: "Cracovia",
          locationLat: 50.0647,
          locationLon: 19.945,
          mediaKey: "media/1.webp",
          thumbKey: "thumbs/1.jpg",
          mimeType: "image/webp",
          createdAt: "2026-11-15T12:00:00.000Z",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      memory: { id: string; createdAt: string };
      syncVersion: number;
    };
    expect(created.memory.createdAt).toBe("2026-11-15T12:00:00.000Z");
    expect(publishSyncVersion).toHaveBeenCalledTimes(1);

    const editRes = await patchMemory(
      new Request(`http://localhost/api/sender/memories/${created.memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({
          caption: "Editada",
          location: "Varsovia",
          createdAt: "2026-11-20T12:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: created.memory.id }) }
    );
    expect(editRes.status).toBe(200);
    const edited = (await editRes.json()) as {
      memory: { caption: string; location: string; locationLat: number | null; createdAt: string };
    };
    expect(edited.memory.caption).toBe("Editada");
    expect(edited.memory.location).toBe("Varsovia");
    expect(edited.memory.locationLat).toBe(50.06); // auto-geocoded
    expect(edited.memory.createdAt).toBe("2026-11-20T12:00:00.000Z");
    expect(publishSyncVersion).toHaveBeenCalledTimes(2);

    // Even if deleteKeys fails unexpectedly, delete route completes cleanly
    deleteKeys.mockRejectedValueOnce(new Error("R2 transient error"));
    const delRes = await deleteMemory(
      new Request(`http://localhost/api/sender/memories/${created.memory.id}`, {
        method: "DELETE",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: created.memory.id }) }
    );
    expect(delRes.status).toBe(200);
    expect(publishSyncVersion).toHaveBeenCalledTimes(3);
  });

  it("updates settings, auto-geocodes cities, saves familyMembers, and resets welcome letter", async () => {
    const res = await patchSettings(
      new Request("http://localhost/api/sender/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({
          senderName: "Alex",
          familyMembers: ["Mamá", "Papá"],
          erasmusCity: "Cracovia",
          homeCity: "Murcia",
          setupCompleted: true,
          resetWelcome: true,
        }),
      })
    );
    expect(res.status).toBe(200);
    const { settings } = (await res.json()) as {
      settings: { senderName: string; familyMembers: string[]; erasmusLat: number; homeLat: number; setupCompleted: boolean; welcomeOpenedAt: string | null };
    };
    expect(settings.senderName).toBe("Alex");
    expect(settings.familyMembers).toEqual(["Mamá", "Papá"]);
    expect(settings.erasmusLat).toBe(50.06);
    expect(settings.homeLat).toBe(50.06);
    expect(settings.setupCompleted).toBe(true);
    expect(settings.welcomeOpenedAt).toBeNull();
    expect(publishSyncVersion).toHaveBeenCalledTimes(1);
  });

  it("rejects empty PATCH body, non-UUID ids, and >280 char captions on photo memories", async () => {
    const badUuid = await patchMemory(
      new Request("http://localhost/api/sender/memories/not-a-uuid", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ caption: "ok" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(badUuid.status).toBe(400);

    const createRes = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({
          type: "photo",
          caption: "Inicial",
          mediaKey: "media/p.webp",
          mimeType: "image/webp",
        }),
      })
    );
    const { memory } = (await createRes.json()) as { memory: { id: string } };

    const emptyPatch = await patchMemory(
      new Request(`http://localhost/api/sender/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: memory.id }) }
    );
    expect(emptyPatch.status).toBe(400);

    const tooLongCaption = await patchMemory(
      new Request(`http://localhost/api/sender/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ caption: "a".repeat(300) }),
      }),
      { params: Promise.resolve({ id: memory.id }) }
    );
    expect(tooLongCaption.status).toBe(400);
  });

  it("manages multiple frames, sends memories to multiple frames without deleting shared R2 media early, and triggers remote reload", async () => {
    const createFrameRes = await postFrame(
      new Request("http://localhost/api/sender/frames", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({ name: "Pareja", recipientLabel: "Laura" }),
      })
    );
    expect(createFrameRes.status).toBe(201);
    const { frame: pareja } = (await createFrameRes.json()) as { frame: { id: string; effectivePairCode: string } };
    expect(pareja.effectivePairCode).toMatch(/^CERQ-/);

    const listRes = await getFrames(new Request("http://localhost/api/sender/frames", { headers: { cookie: senderCookieHeader } }));
    const { frames } = (await listRes.json()) as { frames: { id: string }[] };
    expect(frames).toHaveLength(2);

    const defFrame = await repo.getDefaultFrame();
    const multiCreateRes = await postMemory(
      new Request("http://localhost/api/sender/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: senderCookieHeader },
        body: JSON.stringify({
          frameIds: [defFrame.id, pareja.id],
          type: "photo",
          caption: "Compartida",
          mediaKey: "media/shared.webp",
          thumbKey: "thumbs/shared.jpg",
          mimeType: "image/webp",
          sizeBytes: 98765,
        }),
      })
    );
    expect(multiCreateRes.status).toBe(201);
    const multiJson = (await multiCreateRes.json()) as { memories: { id: string; frameId: string }[] };
    expect(multiJson.memories).toHaveLength(2);

    // Deleting from frame 1 must NOT delete R2 keys because frame 2 still references them
    deleteKeys.mockClear();
    const del1 = await deleteMemory(
      new Request(`http://localhost/api/sender/memories/${multiJson.memories[0].id}`, {
        method: "DELETE",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: multiJson.memories[0].id }) }
    );
    expect(del1.status).toBe(200);
    expect(deleteKeys).not.toHaveBeenCalled();

    // Deleting from frame 2 DOES delete R2 keys because refcount drops to 0
    const del2 = await deleteMemory(
      new Request(`http://localhost/api/sender/memories/${multiJson.memories[1].id}`, {
        method: "DELETE",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: multiJson.memories[1].id }) }
    );
    expect(del2.status).toBe(200);
    expect(deleteKeys).toHaveBeenCalledWith(["media/shared.webp", "thumbs/shared.jpg"]);

    // Remote reload increments reloadNonce and publishes sync with reloadNonce
    const reloadRes = await postFrameReload(
      new Request(`http://localhost/api/sender/frames/${pareja.id}/reload`, {
        method: "POST",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: pareja.id }) }
    );
    expect(reloadRes.status).toBe(200);
    const reloadJson = (await reloadRes.json()) as { reloadNonce: number };
    expect(reloadJson.reloadNonce).toBe(1);
    expect(publishSyncVersion).toHaveBeenLastCalledWith(
      expect.objectContaining({ reloadNonce: 1 }),
      pareja.id
    );

    // Deleting secondary frame works; deleting default frame is rejected
    const delDefault = await deleteFrame(
      new Request(`http://localhost/api/sender/frames/${defFrame.id}`, {
        method: "DELETE",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: defFrame.id }) }
    );
    expect(delDefault.status).toBe(400);

    const delPareja = await deleteFrame(
      new Request(`http://localhost/api/sender/frames/${pareja.id}`, {
        method: "DELETE",
        headers: { cookie: senderCookieHeader },
      }),
      { params: Promise.resolve({ id: pareja.id }) }
    );
    expect(delPareja.status).toBe(200);
  });

  it("aggregates R2 storage usage and sorts heavy memories on GET /api/sender/storage", async () => {
    const defFrame = await repo.getDefaultFrame();
    await repo.createMemory({
      frameId: defFrame.id,
      type: "photo",
      caption: "Foto ligera",
      mediaKey: "media/small.webp",
      thumbKey: "thumbs/small.jpg",
      mimeType: "image/webp",
      sizeBytes: 250_000,
    });
    await repo.createMemory({
      frameId: defFrame.id,
      type: "video",
      caption: "Vídeo pesado",
      mediaKey: "media/heavy.mp4",
      thumbKey: "thumbs/heavy.jpg",
      mimeType: "video/mp4",
      sizeBytes: 45_000_000,
      durationSec: 20,
    });

    const storageRes = await getStorage(
      new Request(`http://localhost/api/sender/storage?frameId=${defFrame.id}`, {
        headers: { cookie: senderCookieHeader },
      })
    );
    expect(storageRes.status).toBe(200);
    const data = (await storageRes.json()) as {
      totalBytes: number;
      quotaBytes: number;
      frameBytes: number;
      heavyMemories: Array<{ caption: string; sizeBytes: number; type: string }>;
    };
    expect(data.totalBytes).toBe(45_250_000);
    expect(data.frameBytes).toBe(45_250_000);
    expect(data.quotaBytes).toBe(10 * 1024 * 1024 * 1024);
    expect(data.heavyMemories[0].caption).toBe("Vídeo pesado");
    expect(data.heavyMemories[0].sizeBytes).toBe(45_000_000);
  });
});
