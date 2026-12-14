import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import type { MemoryRecord } from "@/db/repository";
import { buildArchiveFilename, createBackupZipBlob, formatBytes } from "./export-archive";

function makeMemory(id: string, overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    frameId: "f1",
    type: "photo",
    caption: "Recuerdo",
    location: "Cracovia",
    locationLat: 50.06,
    locationLon: 19.94,
    mediaKey: `media/${id}.webp`,
    thumbKey: `thumbs/${id}.jpg`,
    mimeType: "image/webp",
    width: 1200,
    height: 800,
    durationSec: null,
    sizeBytes: 1234,
    forMorning: false,
    seenAt: null,
    createdAt: "2026-12-14T10:00:00Z",
    ...overrides,
  };
}

describe("export-archive", () => {
  it("builds readable sanitized archive filenames and formats byte sizes", () => {
    const name = buildArchiveFilename(makeMemory("1", { location: "Año Nuevo · Praga" }), 0);
    expect(name).toBe("media/2026-12-14_Ano-Nuevo-Praga_001.webp");
    expect(formatBytes(0)).toBe("0 MB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe("2.50 GB");
  });

  it("packages photos, optional videos, and recuerdos.json into a valid ZIP archive", async () => {
    const photo = makeMemory("p1", { caption: "Foto nieve" });
    const video = makeMemory("v1", {
      type: "video",
      mediaKey: "media/v1.mp4",
      mimeType: "video/mp4",
      caption: "Vídeo plaza",
    });
    const note = makeMemory("n1", {
      type: "note",
      mediaKey: null,
      thumbKey: null,
      mimeType: null,
      caption: "Nota escrita",
    });

    const resWithVideos = await createBackupZipBlob(
      [photo, video, note],
      async (key) => new Uint8Array([1, 2, 3, key.length]),
      {
        includeVideos: true,
        frameNameById: new Map([["f1", "Casa"]]),
      }
    );
    expect(resWithVideos.includedCount).toBe(2);
    expect(resWithVideos.skippedCount).toBe(0);
    expect(resWithVideos.blob.type).toBe("application/zip");
    expect(resWithVideos.blob.size).toBe(resWithVideos.bytes.byteLength);

    const unzipped = unzipSync(resWithVideos.bytes);
    const keys = Object.keys(unzipped);
    expect(keys).toContain("recuerdos.json");
    expect(keys).toContain("media/2026-12-14_Cracovia_001.webp");
    expect(keys).toContain("media/2026-12-14_Cracovia_002.mp4");

    const manifest = JSON.parse(strFromU8(unzipped["recuerdos.json"])) as Array<{
      id: string;
      frameName: string | null;
      fileName: string | null;
    }>;
    expect(manifest).toHaveLength(3);
    expect(manifest[0].frameName).toBe("Casa");
    expect(manifest[2].fileName).toBeNull();

    const resPhotosOnly = await createBackupZipBlob(
      [photo, video, note],
      async () => new Uint8Array([9, 8]),
      { includeVideos: false }
    );
    expect(resPhotosOnly.includedCount).toBe(1);
  });
});
