import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryRepository } from "@/db/repository";
import { SENDER_COOKIE, signSessionToken } from "@/lib/auth";
import type { R2Service } from "@/lib/r2";
import { resetRuntimeForTests, setRuntimeForTests } from "@/lib/runtime";
import { GET as getMemories, POST as postMemory } from "./memories/route";
import { DELETE as deleteMemory, PATCH as patchMemory } from "./memories/[id]/route";
import { PATCH as patchSettings } from "./settings/route";
import { POST as postUploadUrl } from "./upload-url/route";

const SECRET = "z".repeat(40);
const ORIG_ENV = { ...process.env };

let senderCookieHeader = "";
let publishSyncVersion: ReturnType<typeof vi.fn>;
let deleteKeys: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  process.env.SENDER_PASSWORD = "pw";
  process.env.FRAME_PAIR_SECRET = "pair";
  const token = await signSessionToken("sender", SECRET, 3600);
  senderCookieHeader = `${SENDER_COOKIE}=${token}`;

  const repo = createInMemoryRepository();
  publishSyncVersion = vi.fn(async () => {});
  deleteKeys = vi.fn(async () => {});
  const r2: R2Service = {
    createPresignedUpload: vi.fn(async (input) => ({
      uploadUrl: "https://r2.example/put-media",
      key: `media/fake.${input.kind === "photo" ? "webp" : "mp4"}`,
      cacheControl: "public, max-age=31536000, immutable",
      thumbUploadUrl: input.includeThumb ? "https://r2.example/put-thumb" : undefined,
      thumbKey: input.includeThumb ? "thumbs/fake.jpg" : undefined,
    })),
    createPresignedReadUrl: vi.fn(async (key: string) => `https://r2.example/${key}`),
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
    const data = (await ok.json()) as { key: string; thumbKey: string };
    expect(data.key).toMatch(/^media\//);
    expect(data.thumbKey).toMatch(/^thumbs\//);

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
});
