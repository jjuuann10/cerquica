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
});
