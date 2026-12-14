import { describe, expect, it } from "vitest";
import { createR2Service, IMMUTABLE_CACHE_CONTROL, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, validateUploadRequest } from "./r2";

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
    });

    expect(signed.uploadUrl).toContain("https://acc123.r2.cloudflarestorage.com/cerquica/media/");
    expect(signed.uploadUrl).not.toContain("x-amz-checksum-crc32");
    expect(signed.uploadUrl).not.toContain("x-amz-sdk-checksum-algorithm");
    expect(decodeURIComponent(signed.uploadUrl)).toContain("cache-control");
    expect(signed.cacheControl).toBe(IMMUTABLE_CACHE_CONTROL);
  });
});
