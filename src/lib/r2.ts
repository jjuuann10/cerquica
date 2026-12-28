import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";
import type { FrameRecord } from "@/db/repository";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import { decryptJsonSecret } from "./crypto";
import type { ServerEnv } from "./env";

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_THUMB_BYTES = 2 * 1024 * 1024;
export const MAX_PROXY_UPLOAD_BYTES = 4 * 1024 * 1024;
export const PROXY_CHUNK_BYTES = 3 * 1024 * 1024;
export const MAX_CHUNKED_PROXY_UPLOAD_BYTES = 36 * 1024 * 1024;
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export const R2_ACCOUNT_ID_REGEX = /^[a-f0-9]{32}$/i;
export const R2_BUCKET_NAME_REGEX = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const R2_SAFE_HOST_LABEL_REGEX = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/i;

export const customR2ConfigSchema = z.object({
  accountId: z
    .string()
    .trim()
    .regex(R2_ACCOUNT_ID_REGEX, "Account ID inválido (debe ser el identificador hexadecimal de 32 caracteres de Cloudflare)"),
  bucketName: z
    .string()
    .trim()
    .regex(R2_BUCKET_NAME_REGEX, "Nombre de bucket inválido (solo minúsculas, números y guiones)"),
  accessKeyId: z.string().trim().min(4, "Access Key ID requerido").max(150),
  secretAccessKey: z.string().trim().min(4, "Secret Access Key requerido").max(200),
});

const MEDIA_KEY_REGEX = /^(media|thumbs)\/[a-zA-Z0-9-]+\.(webp|jpe?g|png|mp4|webm|mov)$/i;
const MEDIA_KEY_WITH_SVG_REGEX = /^(media|thumbs)\/[a-zA-Z0-9-]+\.(webp|jpe?g|png|mp4|webm|mov|svg)$/i;

export function isAllowedMediaKey(key: string, options?: { allowSvg?: boolean }): boolean {
  if (!key || key.includes("..") || key.includes("\\")) return false;
  return options?.allowSvg ? MEDIA_KEY_WITH_SVG_REGEX.test(key) : MEDIA_KEY_REGEX.test(key);
}

/**
 * Validates actual file magic bytes against the expected MIME type so spoofed
 * payloads (e.g. HTML/JS disguised as an image or video) cannot be uploaded via proxy.
 */
export function validateMediaMagicBytes(bytes: Uint8Array, contentType: string): boolean {
  const mime = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (bytes.byteLength < 4) return false;

  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      bytes.byteLength >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/webp") {
    return (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  if (mime === "video/webm") {
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (mime === "video/mp4" || mime === "video/quicktime") {
    if (bytes.byteLength < 8) return false;
    const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    return boxType === "ftyp" || boxType === "moov" || boxType === "mdat" || boxType === "wide" || boxType === "free";
  }
  return false;
}

const PHOTO_MIMES: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

const VIDEO_MIMES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

export function validateUploadRequest(input: {
  kind: "photo" | "video";
  mimeType: string;
  sizeBytes: number;
}): { ok: true; ext: string } | { ok: false; error: string } {
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) {
    return { ok: false, error: "Tamaño de archivo inválido" };
  }
  if (input.kind === "photo") {
    const ext = PHOTO_MIMES[input.mimeType];
    if (!ext) return { ok: false, error: "Formato de foto no soportado" };
    if (input.sizeBytes > MAX_PHOTO_BYTES) return { ok: false, error: "La foto supera el límite de 15 MB" };
    return { ok: true, ext };
  }
  const ext = VIDEO_MIMES[input.mimeType];
  if (!ext) return { ok: false, error: "Formato de vídeo no soportado" };
  if (input.sizeBytes > MAX_VIDEO_BYTES) return { ok: false, error: "El vídeo supera el límite de 100 MB" };
  return { ok: true, ext };
}

export interface SyncVersionPayload {
  version: number;
  latestMemoryId: string | null;
  updatedAt: string;
  reloadNonce?: number;
}

export interface R2ObjectInfo {
  key: string;
  sizeBytes: number;
  lastModified: string | null;
}

export interface R2ObjectResponse {
  body: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength?: number;
  contentRange?: string;
  etag?: string;
  status: 200 | 206;
}

export class R2RangeNotSatisfiableError extends Error {
  constructor() {
    super("Range Not Satisfiable");
    this.name = "R2RangeNotSatisfiableError";
  }
}

export const MAX_MEDIA_PROXY_RANGE_BYTES = 3_500_000;

export function clampMediaRange(
  rawRange: string | null | undefined,
  maxChunkBytes: number = MAX_MEDIA_PROXY_RANGE_BYTES
): string | undefined {
  if (!rawRange) return undefined;
  const trimmed = rawRange.trim();
  const std = /^bytes=(\d+)-(\d*)$/i.exec(trimmed);
  if (std) {
    const start = Number(std[1]);
    if (!Number.isSafeInteger(start) || start < 0) return undefined;
    const requestedEnd = std[2] ? Number(std[2]) : null;
    if (requestedEnd !== null && (!Number.isSafeInteger(requestedEnd) || requestedEnd < start)) {
      return undefined;
    }
    const maxEnd = start + maxChunkBytes - 1;
    const end = requestedEnd === null ? maxEnd : Math.min(requestedEnd, maxEnd);
    return `bytes=${start}-${end}`;
  }
  const suffix = /^bytes=-(\d+)$/i.exec(trimmed);
  if (suffix) {
    const count = Number(suffix[1]);
    if (!Number.isSafeInteger(count) || count <= 0) return undefined;
    return `bytes=-${Math.min(count, maxChunkBytes)}`;
  }
  return undefined;
}

export interface CustomR2Config {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface R2Service {
  createPresignedUpload(input: {
    kind: "photo" | "video";
    mimeType: string;
    sizeBytes: number;
    includeThumb: boolean;
    thumbSizeBytes?: number;
  }): Promise<{
    uploadUrl: string;
    key: string;
    cacheControl: string;
    thumbUploadUrl?: string;
    thumbKey?: string;
  }>;
  createPresignedReadUrl(key: string, expiresInSec?: number): Promise<string>;
  getObject?(key: string, options?: { range?: string }): Promise<R2ObjectResponse | null>;
  getObjectBuffer?(key: string): Promise<Uint8Array | null>;
  putObject?(key: string, body: Uint8Array, contentType: string, cacheControl?: string): Promise<void>;
  readSyncVersion(frameId?: string): Promise<SyncVersionPayload | null>;
  publishSyncVersion(payload: SyncVersionPayload, frameId?: string): Promise<void>;
  deleteKeys(keys: string[]): Promise<void>;
  listObjects?(): Promise<R2ObjectInfo[]>;
}

export function syncKeyForFrame(frameId?: string): string {
  return frameId ? `sync/${frameId}/version.json` : "sync/version.json";
}

export function createR2Service(
  env: Pick<ServerEnv, "R2_ACCOUNT_ID" | "R2_ACCESS_KEY_ID" | "R2_SECRET_ACCESS_KEY" | "R2_BUCKET_NAME">
): R2Service {
  if (!R2_SAFE_HOST_LABEL_REGEX.test(env.R2_ACCOUNT_ID.trim())) {
    throw new Error("R2_ACCOUNT_ID contiene caracteres no permitidos");
  }
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID.trim()}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  const signHeaders = new Set(["content-type", "cache-control"]);

  async function readSyncObject(Key: string): Promise<SyncVersionPayload | null> {
    try {
      const res = await client.send(
        new GetObjectCommand({
          Bucket: env.R2_BUCKET_NAME,
          Key,
        })
      );
      const text = await res.Body?.transformToString("utf-8");
      if (!text) return null;
      return JSON.parse(text) as SyncVersionPayload;
    } catch {
      return null;
    }
  }

  return {
    async createPresignedUpload(input) {
      const check = validateUploadRequest(input);
      if (!check.ok) throw new Error(check.error);

      const id = crypto.randomUUID();
      const key = `media/${id}.${check.ext}`;
      const putMedia = new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: key,
        ContentType: input.mimeType,
        ContentLength: input.sizeBytes,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      });
      const uploadUrl = await getSignedUrl(client, putMedia, {
        expiresIn: 600,
        signableHeaders: signHeaders,
      });

      if (!input.includeThumb) {
        return { uploadUrl, key, cacheControl: IMMUTABLE_CACHE_CONTROL };
      }

      if (
        input.thumbSizeBytes !== undefined &&
        (!Number.isFinite(input.thumbSizeBytes) || input.thumbSizeBytes <= 0 || input.thumbSizeBytes > MAX_THUMB_BYTES)
      ) {
        throw new Error("La miniatura supera el límite de 2 MB");
      }

      const thumbKey = `thumbs/${id}.jpg`;
      const putThumb = new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: thumbKey,
        ContentType: "image/jpeg",
        ...(input.thumbSizeBytes !== undefined ? { ContentLength: input.thumbSizeBytes } : {}),
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      });
      const thumbUploadUrl = await getSignedUrl(client, putThumb, {
        expiresIn: 600,
        signableHeaders: signHeaders,
      });

      return { uploadUrl, key, cacheControl: IMMUTABLE_CACHE_CONTROL, thumbUploadUrl, thumbKey };
    },

    async createPresignedReadUrl(key, expiresInSec = 900) {
      const cmd = new GetObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: key,
      });
      return getSignedUrl(client, cmd, { expiresIn: expiresInSec });
    },

    async getObject(key, options) {
      try {
        const res = await client.send(
          new GetObjectCommand({
            Bucket: env.R2_BUCKET_NAME,
            Key: key,
            ...(options?.range ? { Range: options.range } : {}),
          })
        );
        if (!res.Body) return null;
        const body = res.Body.transformToWebStream() as ReadableStream<Uint8Array>;
        const status: 200 | 206 = res.ContentRange ? 206 : 200;
        return {
          body,
          contentType: res.ContentType || "application/octet-stream",
          ...(typeof res.ContentLength === "number" ? { contentLength: res.ContentLength } : {}),
          ...(res.ContentRange ? { contentRange: res.ContentRange } : {}),
          ...(res.ETag ? { etag: res.ETag } : {}),
          status,
        };
      } catch (err) {
        const statusCode = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
        const name = (err as { name?: string })?.name;
        if (name === "NoSuchKey" || statusCode === 404) {
          return null;
        }
        if (name === "InvalidRange" || statusCode === 416) {
          throw new R2RangeNotSatisfiableError();
        }
        throw err;
      }
    },

    async getObjectBuffer(key) {
      try {
        const res = await client.send(
          new GetObjectCommand({
            Bucket: env.R2_BUCKET_NAME,
            Key: key,
          })
        );
        if (!res.Body) return null;
        return await res.Body.transformToByteArray();
      } catch (err) {
        const statusCode = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
        const name = (err as { name?: string })?.name;
        if (name === "NoSuchKey" || statusCode === 404) {
          return null;
        }
        throw err;
      }
    },

    async putObject(key, body, contentType, cacheControl = IMMUTABLE_CACHE_CONTROL) {
      await client.send(
        new PutObjectCommand({
          Bucket: env.R2_BUCKET_NAME,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentLength: body.byteLength,
          CacheControl: cacheControl,
        })
      );
    },

    async readSyncVersion(frameId) {
      if (frameId) {
        const scoped = await readSyncObject(syncKeyForFrame(frameId));
        if (scoped) return scoped;
        if (frameId === DEFAULT_FRAME_ID) {
          return readSyncObject("sync/version.json");
        }
        return null;
      }
      return readSyncObject("sync/version.json");
    },

    async publishSyncVersion(payload, frameId) {
      const body = JSON.stringify(payload);
      const key = syncKeyForFrame(frameId);
      await client.send(
        new PutObjectCommand({
          Bucket: env.R2_BUCKET_NAME,
          Key: key,
          Body: body,
          ContentType: "application/json",
          CacheControl: "no-store",
        })
      );
      if (frameId === DEFAULT_FRAME_ID) {
        await client.send(
          new PutObjectCommand({
            Bucket: env.R2_BUCKET_NAME,
            Key: "sync/version.json",
            Body: body,
            ContentType: "application/json",
            CacheControl: "no-store",
          })
        );
      }
    },

    async deleteKeys(keys) {
      const valid = keys.filter(Boolean);
      await Promise.all(
        valid.map(async (Key) => {
          try {
            await client.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key }));
          } catch (err) {
            console.warn(`[cerquica] Failed to delete R2 key ${Key}:`, err);
          }
        })
      );
    },

    async listObjects() {
      const items: R2ObjectInfo[] = [];
      let continuationToken: string | undefined;
      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: env.R2_BUCKET_NAME,
            ContinuationToken: continuationToken,
          })
        );
        for (const obj of res.Contents ?? []) {
          if (!obj.Key) continue;
          items.push({
            key: obj.Key,
            sizeBytes: obj.Size ?? 0,
            lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
          });
        }
        continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (continuationToken);
      return items;
    },
  };
}

export async function verifyR2Connection(
  config: CustomR2Config
): Promise<{ ok: true } | { ok: false; error: string }> {
  const validated = customR2ConfigSchema.safeParse(config);
  if (!validated.success) {
    return { ok: false, error: validated.error.issues[0]?.message ?? "Configuración de R2 inválida" };
  }
  const clean = validated.data;
  try {
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${clean.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: {
        accessKeyId: clean.accessKeyId,
        secretAccessKey: clean.secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    await client.send(new HeadBucketCommand({ Bucket: clean.bucketName }));
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error desconocido";
    return { ok: false, error: `No se pudo conectar al bucket R2: ${msg}` };
  }
}

const MAX_CUSTOM_R2_CACHE_ENTRIES = 200;
const customR2Cache = new Map<string, R2Service>();
const FRAME_R2_META_TTL_MS = 10 * 60 * 1000;
const frameR2MetaCache = new Map<string, { r2ConfigEnc: string | null; expiresAt: number }>();

export function getCachedFrameR2Meta(frameId: string, nowMs: number = Date.now()): { hit: true; r2ConfigEnc: string | null } | { hit: false } {
  const entry = frameR2MetaCache.get(frameId);
  if (!entry) return { hit: false };
  if (entry.expiresAt <= nowMs) {
    frameR2MetaCache.delete(frameId);
    return { hit: false };
  }
  return { hit: true, r2ConfigEnc: entry.r2ConfigEnc };
}

export function setCachedFrameR2Meta(frameId: string, r2ConfigEnc: string | null, nowMs: number = Date.now()): void {
  frameR2MetaCache.set(frameId, { r2ConfigEnc, expiresAt: nowMs + FRAME_R2_META_TTL_MS });
}

export function invalidateFrameR2Cache(frameId?: string): void {
  if (frameId) {
    frameR2MetaCache.delete(frameId);
  } else {
    frameR2MetaCache.clear();
  }
}

export function resolveR2ForFrame(
  frame: Pick<FrameRecord, "id" | "r2ConfigEnc"> | null | undefined,
  defaultR2: R2Service,
  encryptionSecret: string,
  fallbackSecret?: string
): { r2: R2Service; storageGroup: string; hasCustomR2: boolean; bucketLabel: string | null } {
  if (!frame?.r2ConfigEnc) {
    return { r2: defaultR2, storageGroup: "instance", hasCustomR2: false, bucketLabel: null };
  }
  let decoded = decryptJsonSecret<CustomR2Config>(frame.r2ConfigEnc, encryptionSecret);
  if (!decoded && fallbackSecret && fallbackSecret !== encryptionSecret) {
    decoded = decryptJsonSecret<CustomR2Config>(frame.r2ConfigEnc, fallbackSecret);
  }
  if (
    !decoded ||
    !decoded.accountId ||
    !decoded.bucketName ||
    !decoded.accessKeyId ||
    !decoded.secretAccessKey ||
    !R2_SAFE_HOST_LABEL_REGEX.test(decoded.accountId.trim())
  ) {
    return { r2: defaultR2, storageGroup: "instance", hasCustomR2: false, bucketLabel: null };
  }

  let service = customR2Cache.get(frame.r2ConfigEnc);
  if (!service) {
    service = createR2Service({
      R2_ACCOUNT_ID: decoded.accountId,
      R2_BUCKET_NAME: decoded.bucketName,
      R2_ACCESS_KEY_ID: decoded.accessKeyId,
      R2_SECRET_ACCESS_KEY: decoded.secretAccessKey,
    });
    if (customR2Cache.size >= MAX_CUSTOM_R2_CACHE_ENTRIES) {
      const oldestKey = customR2Cache.keys().next().value;
      if (oldestKey !== undefined) customR2Cache.delete(oldestKey);
    }
    customR2Cache.set(frame.r2ConfigEnc, service);
  }

  return {
    r2: service,
    storageGroup: `custom:${frame.id}`,
    hasCustomR2: true,
    bucketLabel: decoded.bucketName,
  };
}
