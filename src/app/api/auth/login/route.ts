import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  constantTimeEquals,
  SENDER_COOKIE,
  SENDER_TTL_SECONDS,
  signSessionToken,
} from "@/lib/auth";
import { getServerEnv } from "@/lib/env";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp } from "@/lib/rate-limit";

const loginSchema = z.object({
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const limitKey = `login:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 5, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Contraseña requerida" }, { status: 400 });
  }

  const env = getServerEnv();
  const valid = await constantTimeEquals(parsed.data.password, env.SENDER_PASSWORD);
  if (!valid) {
    return NextResponse.json({ error: "Contraseña incorrecta" }, { status: 401 });
  }

  clearAuthRateLimit(limitKey);
  const token = await signSessionToken("sender", env.SESSION_SECRET, SENDER_TTL_SECONDS);
  const response = NextResponse.json({ ok: true });
  attachSessionCookie(response, SENDER_COOKIE, token, SENDER_TTL_SECONDS);
  return response;
}
