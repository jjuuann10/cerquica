import { NextResponse } from "next/server";
import { getEncryptionSecret, getSessionSecret, resolveFrameAuth } from "@/lib/auth";
import {
  getCachedFrameR2Meta,
  resolveR2ForFrame,
  setCachedFrameR2Meta,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  // Fast path: paired frames using the instance R2 read sync/version.json with ZERO Neon compute.
  let targetR2 = r2;
  if (!(auth.role === "frame" && auth.r2Mode === "instance")) {
    const cached = getCachedFrameR2Meta(auth.frameId);
    let r2ConfigEnc: string | null;
    if (cached.hit) {
      r2ConfigEnc = cached.r2ConfigEnc;
    } else {
      const frame = await repo.getFrameById(auth.frameId);
      r2ConfigEnc = frame?.r2ConfigEnc ?? null;
      setCachedFrameR2Meta(auth.frameId, r2ConfigEnc);
    }
    if (r2ConfigEnc) {
      targetR2 = resolveR2ForFrame(
        { id: auth.frameId, r2ConfigEnc },
        r2,
        getEncryptionSecret(),
        getSessionSecret()
      ).r2;
    }
  }

  const sync = await targetR2.readSyncVersion(auth.frameId);
  return NextResponse.json(sync ?? { version: null, latestMemoryId: null, updatedAt: null }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
