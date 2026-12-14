import { NextResponse } from "next/server";
import { requireFrameOrSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

  const { r2 } = getRuntime();
  const sync = await r2.readSyncVersion();
  return NextResponse.json(sync ?? { version: null, latestMemoryId: null, updatedAt: null }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
