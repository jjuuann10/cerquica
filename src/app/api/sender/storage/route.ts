import { NextResponse } from "next/server";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import { requireSender, resolveSenderFrameId } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const R2_FREE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo, r2 } = getRuntime();
  const frameIdOrError = await resolveSenderFrameId(request, repo);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const [frames, allMemories, r2Objects] = await Promise.all([
    repo.listFrames(),
    repo.listAllMemories(),
    r2.listObjects ? r2.listObjects() : Promise.resolve([]),
  ]);

  const frameNameById = new Map(frames.map((f) => [f.id, f.name]));
  const objectSizeByKey = new Map(r2Objects.map((o) => [o.key, o.sizeBytes]));

  const mediaObjects = r2Objects.filter((o) => o.key.startsWith("media/") || o.key.startsWith("thumbs/"));
  let totalBytes = 0;
  if (mediaObjects.length > 0) {
    totalBytes = mediaObjects.reduce((sum, o) => sum + o.sizeBytes, 0);
  } else {
    const seenKeys = new Set<string>();
    for (const m of allMemories) {
      if (!m.mediaKey || seenKeys.has(m.mediaKey)) continue;
      seenKeys.add(m.mediaKey);
      totalBytes += m.sizeBytes ?? 0;
    }
  }

  const seenFrameKeys = new Set<string>();
  let frameBytes = 0;
  for (const m of allMemories) {
    if ((m.frameId ?? DEFAULT_FRAME_ID) !== frameIdOrError || !m.mediaKey) continue;
    if (seenFrameKeys.has(m.mediaKey)) continue;
    seenFrameKeys.add(m.mediaKey);
    frameBytes += objectSizeByKey.get(m.mediaKey) ?? m.sizeBytes ?? 0;
    if (m.thumbKey && !seenFrameKeys.has(m.thumbKey)) {
      seenFrameKeys.add(m.thumbKey);
      frameBytes += objectSizeByKey.get(m.thumbKey) ?? 0;
    }
  }

  const heavyMemories = allMemories
    .filter((m) => m.type === "photo" || m.type === "video")
    .map((m) => {
      const sizeBytes = (m.mediaKey ? objectSizeByKey.get(m.mediaKey) : undefined) ?? m.sizeBytes ?? 0;
      return {
        id: m.id,
        frameId: m.frameId ?? DEFAULT_FRAME_ID,
        frameName: frameNameById.get(m.frameId ?? DEFAULT_FRAME_ID) ?? "Casa",
        type: m.type,
        caption: m.caption,
        location: m.location,
        createdAt: m.createdAt,
        mediaKey: m.mediaKey,
        thumbKey: m.thumbKey,
        mimeType: m.mimeType,
        durationSec: m.durationSec,
        sizeBytes,
      };
    })
    .sort((a, b) => {
      if (b.sizeBytes !== a.sizeBytes) return b.sizeBytes - a.sizeBytes;
      if (a.type !== b.type) return a.type === "video" ? -1 : 1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    })
    .slice(0, 20);

  return NextResponse.json({
    totalBytes,
    quotaBytes: R2_FREE_QUOTA_BYTES,
    frameBytes,
    objectCount: mediaObjects.length,
    heavyMemories,
  });
}
