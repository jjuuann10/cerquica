import { describe, expect, it } from "vitest";
import { encryptJsonSecret } from "./crypto";
import {
  clampMediaRange,
  createR2Service,
  IMMUTABLE_CACHE_CONTROL,
  MAX_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  MAX_VIDEO_BYTES,
  resolveR2ForFrame,
  validateMediaMagicBytes,
  validateUploadRequest,
  verifyR2Connection,
} from "./r2";

describe("r2 upload validation & presigned URLs", () => {
  it("accepts valid photo and video MIME types within limits", () => {
    expect(validateUploadRequest({ kind: "photo", mimeType: "image/webp", sizeBytes: 500_000 })).toEqual({
      ok: true,
      ext: "webp",
    });
    expect(validateUploadRequest({ kind: "video", mimeType: "video/mp4", sizeBytes: 50 * 1024 * 1024 })).toEqual({
      ok: true,
      ext: "mp4",
    });
  });

  it("rejects oversized files (>100 MB video / >15 MB photo) and unsupported MIME types", () => {
    expect(validateUploadRequest({ kind: "video", mimeType: "video/mp4", sizeBytes: MAX_VIDEO_BYTES + 1 }).ok).toBe(
      false
    );
    expect(validateUploadRequest({ kind: "photo", mimeType: "image/jpeg", sizeBytes: MAX_PHOTO_BYTES + 1 }).ok).toBe(
      false
    );
    expect(validateUploadRequest({ kind: "photo", mimeType: "application/pdf", sizeBytes: 1000 }).ok).toBe(false);
    expect(validateUploadRequest({ kind: "video", mimeType: "image/png", sizeBytes: 1000 }).ok).toBe(false);
  });

  it("generates R2-compatible presigned PUT URLs without empty CRC32 checksums and with signed cache-control", async () => {
    const r2 = createR2Service({
      R2_ACCOUNT_ID: "acc123",
      R2_ACCESS_KEY_ID: "key123",
      R2_SECRET_ACCESS_KEY: "sec123",
      R2_BUCKET_NAME: "cerquica",
    });
    const signed = await r2.createPresignedUpload({
      kind: "photo",
      mimeType: "image/webp",
      sizeBytes: 12345,
      includeThumb: true,
      thumbSizeBytes: 8192,
    });

    expect(signed.uploadUrl).toContain("https://acc123.r2.cloudflarestorage.com/cerquica/media/");
    expect(signed.uploadUrl).not.toContain("x-amz-checksum-crc32");
    expect(signed.uploadUrl).not.toContain("x-amz-sdk-checksum-algorithm");
    expect(decodeURIComponent(signed.uploadUrl)).toContain("cache-control");
    expect(signed.thumbUploadUrl).toContain("https://acc123.r2.cloudflarestorage.com/cerquica/thumbs/");
    expect(signed.cacheControl).toBe(IMMUTABLE_CACHE_CONTROL);

    await expect(
      r2.createPresignedUpload({
        kind: "photo",
        mimeType: "image/webp",
        sizeBytes: 12345,
        includeThumb: true,
        thumbSizeBytes: MAX_THUMB_BYTES + 1,
      })
    ).rejects.toThrow(/2 MB/);
  });

  it("rejects SSRF-like accountId values in verifyR2Connection and supports ENCRYPTION_KEY fallback in resolveR2ForFrame", async () => {
    const ssrf = await verifyR2Connection({
      accountId: "169.254.169.254/latest#",
      bucketName: "valid-bucket",
      accessKeyId: "key123",
      secretAccessKey: "secret123",
    });
    expect(ssrf.ok).toBe(false);

    const defaultR2 = createR2Service({
      R2_ACCOUNT_ID: "acc123",
      R2_ACCESS_KEY_ID: "key123",
      R2_SECRET_ACCESS_KEY: "sec123",
      R2_BUCKET_NAME: "default-bucket",
    });
    const oldSecret = "o".repeat(40);
    const newEncryptionKey = "e".repeat(40);
    const encWithOld = encryptJsonSecret(
      {
        accountId: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
        bucketName: "custom-bucket",
        accessKeyId: "k12345",
        secretAccessKey: "s12345",
      },
      oldSecret
    );
    const resolved = resolveR2ForFrame(
      { id: "00000000-0000-4000-8000-000000000002", r2ConfigEnc: encWithOld },
      defaultR2,
      newEncryptionKey,
      oldSecret
    );
    expect(resolved.hasCustomR2).toBe(true);
    expect(resolved.bucketLabel).toBe("custom-bucket");
  });

  it("clamps HTTP Range headers cleanly to stay under Vercel payload limits", () => {
    expect(clampMediaRange(null)).toBeUndefined();
    expect(clampMediaRange("bytes=0-", 1000)).toBe("bytes=0-999");
    expect(clampMediaRange("bytes=0-1", 1000)).toBe("bytes=0-1");
    expect(clampMediaRange("bytes=500-5000", 1000)).toBe("bytes=500-1499");
    expect(clampMediaRange("bytes=-250", 1000)).toBe("bytes=-250");
    expect(clampMediaRange("bytes=-5000", 1000)).toBe("bytes=-1000");
    expect(clampMediaRange("bytes=100-50", 1000)).toBeUndefined();
    expect(clampMediaRange("bytes=0-10, 20-30", 1000)).toBeUndefined();
  });

  it("validates real media file magic bytes and rejects forged payloads", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
    const html = new TextEncoder().encode("<svg onload=alert(1)>");

    expect(validateMediaMagicBytes(jpeg, "image/jpeg")).toBe(true);
    expect(validateMediaMagicBytes(png, "image/png")).toBe(true);
    expect(validateMediaMagicBytes(webp, "image/webp")).toBe(true);
    expect(validateMediaMagicBytes(mp4, "video/mp4")).toBe(true);
    expect(validateMediaMagicBytes(mp4, "video/quicktime")).toBe(true);
    expect(validateMediaMagicBytes(webm, "video/webm")).toBe(true);

    expect(validateMediaMagicBytes(html, "image/jpeg")).toBe(false);
    expect(validateMediaMagicBytes(html, "image/webp")).toBe(false);
    expect(validateMediaMagicBytes(jpeg, "image/png")).toBe(false);
    expect(validateMediaMagicBytes(new Uint8Array([1, 2]), "image/webp")).toBe(false);
  });
});
