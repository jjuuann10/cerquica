import { NextResponse } from "next/server";
import { resolveFrameAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const settings = await repo.markWelcomeOpened(auth.frameId);
  return NextResponse.json({ settings });
}
