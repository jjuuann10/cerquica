import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const { geocode } = getRuntime();
  const results = await geocode(q);
  return NextResponse.json({ results });
}
