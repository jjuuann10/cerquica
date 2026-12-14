import { NextResponse } from "next/server";
import { getRuntime } from "@/lib/runtime";

export async function GET() {
  const { repo } = getRuntime();
  const userCount = await repo.countUsers();
  return NextResponse.json(
    { needsBootstrap: userCount === 0, userCount },
    { headers: { "Cache-Control": "no-store" } }
  );
}
