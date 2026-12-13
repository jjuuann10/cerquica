import { NextResponse } from "next/server";
import { requireFrameOrSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const settings = await repo.markWelcomeOpened();
  return NextResponse.json({ settings });
}
