import { NextResponse } from "next/server";
import { getRuntime } from "@/lib/runtime";

export async function GET() {
  const { repo } = getRuntime();
  const [admin, userCount] = await Promise.all([repo.getInstanceAdmin(), repo.countUsers()]);
  return NextResponse.json(
    { needsBootstrap: !admin, userCount },
    { headers: { "Cache-Control": "no-store" } }
  );
}
