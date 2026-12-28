import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { customR2ConfigSchema } from "@/lib/r2";
import { checkAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const limitKey = `test_r2:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 15, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos comprobando R2. Espera unos minutos." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = customR2ConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Credenciales R2 inválidas" }, { status: 400 });
  }

  const { verifyCustomR2 } = getRuntime();
  const result = await verifyCustomR2(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
