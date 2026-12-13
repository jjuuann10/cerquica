import { describe, expect, it } from "vitest";
import { computeScaledDimensions, validateClientMediaFile } from "./media-client";

describe("media-client helpers", () => {
  it("scales dimensions down to maxEdge preserving aspect ratio without upscaling", () => {
    expect(computeScaledDimensions(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeScaledDimensions(1500, 3000, 1920)).toEqual({ width: 960, height: 1920 });
    expect(computeScaledDimensions(800, 600, 1920)).toEqual({ width: 800, height: 600 });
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
