import { NextResponse } from "next/server";
import { requireFrameAccess, resolveSenderAuth, resolveSenderFrameId } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const frameIdOrError = await resolveSenderFrameId(request, repo, auth);
  if (frameIdOrError instanceof NextResponse) return frameIdOrError;

  const access = await requireFrameAccess(repo, auth, frameIdOrError, "member");
  if (access instanceof NextResponse) return access;

  const reactions = await repo.listRecentReactions(25, frameIdOrError);
  return NextResponse.json({ reactions });
}
