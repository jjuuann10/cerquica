import { NextResponse } from "next/server";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  resolveSenderFrameId,
} from "@/lib/auth";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

const R2_FREE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

export async function GET(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const frameIdOrError = await resolveSenderFrameId(request, repo, auth);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const access = await requireFrameAccess(repo, auth, frameIdOrError, "owner");
  if (access instanceof NextResponse) return access;

  const activeFrame = await repo.getFrameById(frameIdOrError);
  if (!activeFrame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const encSecret = getEncryptionSecret();
  const fallbackSecret = getSessionSecret();
  const activeR2Info = resolveR2ForFrame(activeFrame, r2, encSecret, fallbackSecret);

  const [frames, allMemories, r2Objects] = await Promise.all([
    auth.userId
      ? repo.listFramesForUser(auth.userId).then((list) => list.filter((f) => f.role === "owner"))
      : repo.listFrames(),
    repo.listAllMemories(),
    activeR2Info.r2.listObjects ? activeR2Info.r2.listObjects() : Promise.resolve([]),
  ]);

  const sameStorageFrameIds = new Set(
    frames
      .filter((f) => resolveR2ForFrame(f, r2, encSecret, fallbackSecret).storageGroup === activeR2Info.storageGroup)
      .map((f) => f.id)
  );
  sameStorageFrameIds.add(frameIdOrError);

  const frameNameById = new Map(frames.map((f) => [f.id, f.name]));
  const objectSizeByKey = new Map(r2Objects.map((o) => [o.key, o.sizeBytes]));
  const scopedMemories = allMemories.filter((m) => sameStorageFrameIds.has(m.frameId ?? DEFAULT_FRAME_ID));

  const mediaObjects = r2Objects.filter((o) => o.key.startsWith("media/") || o.key.startsWith("thumbs/"));
  let totalBytes = 0;
  if (mediaObjects.length > 0) {
    totalBytes = mediaObjects.reduce((sum, o) => sum + o.sizeBytes, 0);
  } else {
    const seenKeys = new Set<string>();
    for (const m of scopedMemories) {
      if (!m.mediaKey || seenKeys.has(m.mediaKey)) continue;
      seenKeys.add(m.mediaKey);
      totalBytes += m.sizeBytes ?? 0;
    }
  }

  const seenFrameKeys = new Set<string>();
  let frameBytes = 0;
  for (const m of scopedMemories) {
    if ((m.frameId ?? DEFAULT_FRAME_ID) !== frameIdOrError || !m.mediaKey) continue;
    if (seenFrameKeys.has(m.mediaKey)) continue;
    seenFrameKeys.add(m.mediaKey);
    frameBytes += objectSizeByKey.get(m.mediaKey) ?? m.sizeBytes ?? 0;
    if (m.thumbKey && !seenFrameKeys.has(m.thumbKey)) {
      seenFrameKeys.add(m.thumbKey);
      frameBytes += objectSizeByKey.get(m.thumbKey) ?? 0;
    }
  }

  const heavyMemories = scopedMemories
    .filter((m) => m.type === "photo" || m.type === "video")
    .map((m) => {
      const sizeBytes = (m.mediaKey ? objectSizeByKey.get(m.mediaKey) : undefined) ?? m.sizeBytes ?? 0;
      return {
        id: m.id,
        frameId: m.frameId ?? DEFAULT_FRAME_ID,
        frameName: frameNameById.get(m.frameId ?? DEFAULT_FRAME_ID) ?? activeFrame.name,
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
    hasCustomR2: activeR2Info.hasCustomR2,
    bucketLabel: activeR2Info.bucketLabel,
    heavyMemories,
  });
}
