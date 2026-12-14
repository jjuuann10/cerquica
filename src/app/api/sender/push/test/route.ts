import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { sendTestPushNotification } from "@/lib/notifications";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const result = await sendTestPushNotification(repo);
  return NextResponse.json(result);
}
