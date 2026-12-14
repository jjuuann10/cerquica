import { NextResponse } from "next/server";
import { requireSender, resolveSenderFrameId } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const frameIdOrError = await resolveSenderFrameId(request, repo);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const reactions = await repo.listRecentReactions(25, frameIdOrError);
  return NextResponse.json({ reactions });
}
