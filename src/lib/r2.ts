import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FrameRecord } from "@/db/repository";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import { decryptJsonSecret } from "./crypto";
import type { ServerEnv } from "./env";

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

const MEDIA_KEY_REGEX = /^(media|thumbs)\/[a-zA-Z0-9-]+\.(webp|jpe?g|png|mp4|webm|mov|svg)$/i;

export function isAllowedMediaKey(key: string): boolean {
  if (!key || key.includes("..") || key.includes("\\")) return false;
  return MEDIA_KEY_REGEX.test(key);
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
  }): Promise<{
    uploadUrl: string;
    key: string;
    cacheControl: string;
    thumbUploadUrl?: string;
    thumbKey?: string;
  }>;
  createPresignedReadUrl(key: string, expiresInSec?: number): Promise<string>;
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
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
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

      const thumbKey = `thumbs/${id}.jpg`;
      const putThumb = new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: thumbKey,
        ContentType: "image/jpeg",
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
  try {
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
    await client.send(new HeadBucketCommand({ Bucket: config.bucketName }));
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error desconocido";
    return { ok: false, error: `No se pudo conectar al bucket R2: ${msg}` };
  }
}

const customR2Cache = new Map<string, R2Service>();

export function resolveR2ForFrame(
  frame: Pick<FrameRecord, "id" | "r2ConfigEnc"> | null | undefined,
  defaultR2: R2Service,
  sessionSecret: string
): { r2: R2Service; storageGroup: string; hasCustomR2: boolean; bucketLabel: string | null } {
  if (!frame?.r2ConfigEnc) {
    return { r2: defaultR2, storageGroup: "instance", hasCustomR2: false, bucketLabel: null };
  }
  const decoded = decryptJsonSecret<CustomR2Config>(frame.r2ConfigEnc, sessionSecret);
  if (!decoded || !decoded.accountId || !decoded.bucketName || !decoded.accessKeyId || !decoded.secretAccessKey) {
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
    customR2Cache.set(frame.r2ConfigEnc, service);
  }

  return {
    r2: service,
    storageGroup: `custom:${frame.id}`,
    hasCustomR2: true,
    bucketLabel: decoded.bucketName,
  };
}
