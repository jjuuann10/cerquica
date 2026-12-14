import { NextResponse } from "next/server";
import { resolveFrameAuth } from "@/lib/auth";
import { getUnreadQueue } from "@/lib/frame-logic";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  await repo.touchFrameLastSeen(auth.frameId);
  const [settings, memories] = await Promise.all([
    repo.getSettings(auth.frameId),
    repo.listMemories(auth.frameId),
  ]);
  const unreadQueue = getUnreadQueue(memories);

  return NextResponse.json({
    settings,
    memories,
    unreadQueue,
  });
}
