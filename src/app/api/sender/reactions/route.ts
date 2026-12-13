import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const reactions = await repo.listRecentReactions(25);
  return NextResponse.json({ reactions });
}
