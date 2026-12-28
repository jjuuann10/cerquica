import { NextResponse } from "next/server";
import { resolveSenderAuth } from "@/lib/auth";
import { sendTestPushNotification } from "@/lib/notifications";
import { checkAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const limitKey = `push_test:${auth.userId ?? getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 10, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiadas pruebas de notificación seguidas. Espera unos minutos." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const result = await sendTestPushNotification(repo, {}, auth.userId);
  return NextResponse.json(result);
}
