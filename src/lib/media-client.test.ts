import { describe, expect, it } from "vitest";
import {
  computeEvenVideoDimensions,
  computeScaledDimensions,
  shouldTranscodeVideo,
  validateClientMediaFile,
} from "./media-client";

describe("media-client helpers", () => {
  it("scales dimensions down to maxEdge preserving aspect ratio without upscaling", () => {
    expect(computeScaledDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeScaledDimensions(1500, 3000, 1920)).toEqual({ width: 960, height: 1920 });
    expect(computeScaledDimensions(800, 600, 1920)).toEqual({ width: 800, height: 600 });
  });

  it("scales 4K portrait/landscape videos to even 1080p dimensions and decides when transcoding is needed", () => {
    expect(computeEvenVideoDimensions(2160, 3840)).toEqual({ width: 1080, height: 1920 });
    expect(computeEvenVideoDimensions(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(computeEvenVideoDimensions(721, 1281)).toEqual({ width: 720, height: 1280 });

    // Already compatible compact 1080p H.264 MP4 -> skip transcoding
    expect(
      shouldTranscodeVideo({
        mimeType: "video/mp4",
        codec: "avc",
        width: 1080,
        height: 1920,
        sizeBytes: 4 * 1024 * 1024,
      })
    ).toBe(false);

    // QuickTime .mov, 4K, HEVC, or oversized MP4 -> transcode to universal 1080p H.264 MP4
    expect(
      shouldTranscodeVideo({
        mimeType: "video/quicktime",
        codec: "hevc",
        width: 2160,
        height: 3840,
        sizeBytes: 46 * 1024 * 1024,
      })
    ).toBe(true);
    expect(
      shouldTranscodeVideo({
        mimeType: "video/mp4",
        codec: "hevc",
        width: 1080,
        height: 1920,
        sizeBytes: 3 * 1024 * 1024,
      })
    ).toBe(true);
    expect(
      shouldTranscodeVideo({
        mimeType: "video/mp4",
        codec: "avc",
        width: 1080,
        height: 1920,
        sizeBytes: 25 * 1024 * 1024,
      })
    ).toBe(true);
  });

  it("validates allowed photo/video files and rejects unsupported types or >100 MB videos", () => {
    const goodPhoto = new File(["abc"], "foto.jpg", { type: "image/jpeg" });
    expect(validateClientMediaFile(goodPhoto)).toEqual({ ok: true, kind: "photo" });

    const badFile = new File(["abc"], "doc.pdf", { type: "application/pdf" });
    expect(validateClientMediaFile(badFile).ok).toBe(false);

    const hugeVideo = { type: "video/mp4", size: 105 * 1024 * 1024, name: "big.mp4" } as File;
    expect(validateClientMediaFile(hugeVideo).ok).toBe(false);
  });
});
