import { NextResponse } from "next/server";
import { resolveSenderAuth } from "@/lib/auth";
import { sendTestPushNotification } from "@/lib/notifications";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const result = await sendTestPushNotification(repo, {}, auth.userId);
  return NextResponse.json(result);
}
