import { describe, expect, it } from "vitest";
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, validateUploadRequest } from "./r2";

describe("r2 upload validation", () => {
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
});
