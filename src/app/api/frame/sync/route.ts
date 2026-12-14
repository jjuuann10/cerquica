import { NextResponse } from "next/server";
import { getSessionSecret, resolveFrameAuth } from "@/lib/auth";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const frame = await repo.getFrameById(auth.frameId);
  const frameR2 = resolveR2ForFrame(frame, r2, getSessionSecret()).r2;
  const sync = await frameR2.readSyncVersion(auth.frameId);
  return NextResponse.json(sync ?? { version: null, latestMemoryId: null, updatedAt: null }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
