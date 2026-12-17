import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  FRAME_COOKIE,
  FRAME_TTL_SECONDS,
  type FrameR2Mode,
  getSessionSecret,
  resolveFrameAuth,
  signSessionToken,
} from "@/lib/auth";
import { getUnreadQueue } from "@/lib/frame-logic";
import { setCachedFrameR2Meta } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  await repo.touchFrameLastSeen(auth.frameId);
  const [frame, settings, memories] = await Promise.all([
    repo.getFrameById(auth.frameId),
    repo.getSettings(auth.frameId),
    repo.listMemories(auth.frameId),
  ]);
  const unreadQueue = getUnreadQueue(memories);

  const actualR2Mode: FrameR2Mode = frame?.r2ConfigEnc ? "custom" : "instance";
  setCachedFrameR2Meta(auth.frameId, frame?.r2ConfigEnc ?? null);

  const response = NextResponse.json({
    settings,
    memories,
    unreadQueue,
  });

  // Upgrade legacy or stale frame cookies with r2Mode so /api/frame/sync avoids Neon completely
  if (auth.role === "frame" && auth.r2Mode !== actualR2Mode) {
    const token = await signSessionToken(
      "frame",
      getSessionSecret(),
      FRAME_TTL_SECONDS,
      undefined,
      auth.frameId,
      undefined,
      actualR2Mode
    );
    attachSessionCookie(response, FRAME_COOKIE, token, FRAME_TTL_SECONDS);
  }

  return response;
}
