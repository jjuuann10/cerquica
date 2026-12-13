import { NextResponse } from "next/server";
import { requireFrameOrSender } from "@/lib/auth";
import { getUnreadQueue } from "@/lib/frame-logic";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  await repo.touchFrameLastSeen();
  const [settings, memories] = await Promise.all([repo.getSettings(), repo.listMemories()]);
  const unreadQueue = getUnreadQueue(memories);

  return NextResponse.json({
    settings,
    memories,
    unreadQueue,
  });
}
