import { NextResponse } from "next/server";
import { resolveFrameAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const sync = await r2.readSyncVersion(auth.frameId);
  return NextResponse.json(sync ?? { version: null, latestMemoryId: null, updatedAt: null }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
