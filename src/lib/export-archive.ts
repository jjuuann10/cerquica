import { strToU8, zipSync } from "fflate";
import type { MemoryRecord } from "@/db/repository";

export interface ArchiveManifestEntry {
  id: string;
  frameName: string | null;
  type: MemoryRecord["type"];
  caption: string | null;
  location: string | null;
  locationLat: number | null;
  locationLon: number | null;
  createdAt: string;
  seenAt: string | null;
  fileName: string | null;
  sizeBytes: number | null;
}

function sanitizeSegment(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
}

function resolveExtension(memory: MemoryRecord): string {
  if (memory.mediaKey) {
    const match = /\.([a-zA-Z0-9]+)$/.exec(memory.mediaKey);
    if (match) return match[1].toLowerCase();
  }
  switch (memory.mimeType) {
    case "image/webp":
      return "webp";
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    case "video/quicktime":
      return "mov";
    default:
      return memory.type === "video" ? "mp4" : "jpg";
  }
}

export function buildArchiveFilename(memory: MemoryRecord, index: number): string {
  const datePart = memory.createdAt.slice(0, 10) || "recuerdo";
  const locPart = memory.location ? sanitizeSegment(memory.location) : "";
  const seq = String(index + 1).padStart(3, "0");
  const ext = resolveExtension(memory);
  return `media/${datePart}${locPart ? `_${locPart}` : ""}_${seq}.${ext}`;
}

export function buildMemoriesManifest(
  memories: MemoryRecord[],
  options?: {
    frameNameById?: Map<string, string>;
    fileNameByMemoryId?: Map<string, string>;
  }
): ArchiveManifestEntry[] {
  return memories.map((m) => ({
    id: m.id,
    frameName: m.frameId ? (options?.frameNameById?.get(m.frameId) ?? null) : null,
    type: m.type,
    caption: m.caption,
    location: m.location,
    locationLat: m.locationLat,
    locationLon: m.locationLon,
    createdAt: m.createdAt,
    seenAt: m.seenAt,
    fileName: options?.fileNameByMemoryId?.get(m.id) ?? null,
    sizeBytes: m.sizeBytes ?? null,
  }));
}

export async function createBackupZipBlob(
  memories: MemoryRecord[],
  fetchMediaBytes: (mediaKey: string) => Promise<Uint8Array | null>,
  options?: {
    includeVideos?: boolean;
    frameNameById?: Map<string, string>;
    onProgress?: (completed: number, total: number) => void;
  }
): Promise<{ blob: Blob; bytes: Uint8Array; includedCount: number; skippedCount: number }> {
  const includeVideos = options?.includeVideos ?? true;
  const mediaTargets = memories.filter(
    (m) => m.mediaKey && (m.type === "photo" || (m.type === "video" && includeVideos))
  );

  const zipFiles: Record<string, Uint8Array> = {};
  const fileNameByMemoryId = new Map<string, string>();
  const bytesCache = new Map<string, Uint8Array | null>();

  let includedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < mediaTargets.length; i++) {
    const m = mediaTargets[i];
    const key = m.mediaKey!;
    let bytes: Uint8Array | null;
    if (bytesCache.has(key)) {
      bytes = bytesCache.get(key) ?? null;
    } else {
      bytes = await fetchMediaBytes(key).catch(() => null);
      bytesCache.set(key, bytes);
    }

    if (bytes && bytes.byteLength > 0) {
      const archivePath = buildArchiveFilename(m, i);
      zipFiles[archivePath] = bytes;
      fileNameByMemoryId.set(m.id, archivePath);
      includedCount += 1;
    } else {
      skippedCount += 1;
    }
    options?.onProgress?.(i + 1, mediaTargets.length);
  }

  const manifest = buildMemoriesManifest(memories, {
    frameNameById: options?.frameNameById,
    fileNameByMemoryId,
  });
  zipFiles["recuerdos.json"] = strToU8(JSON.stringify(manifest, null, 2));

  const zipped = zipSync(zipFiles, { level: 0 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  return {
    blob: new Blob([copy.buffer], { type: "application/zip" }),
    bytes: copy,
    includedCount,
    skippedCount,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}
