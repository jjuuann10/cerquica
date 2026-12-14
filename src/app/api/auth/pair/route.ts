import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  constantTimeEquals,
  FRAME_COOKIE,
  FRAME_TTL_SECONDS,
  signSessionToken,
} from "@/lib/auth";
import { getServerEnv } from "@/lib/env";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp } from "@/lib/rate-limit";

const pairSchema = z.object({
  code: z.string().min(1),
});

export async function GET(request: Request) {
  const limitKey = `pair:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 5, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos de emparejamiento." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const url = new URL(request.url);
  const code = (url.searchParams.get("pair") ?? "").trim();
  const env = getServerEnv();

  if (!code || !(await constantTimeEquals(code, env.FRAME_PAIR_SECRET))) {
    return NextResponse.json({ error: "Código de emparejamiento inválido" }, { status: 401 });
  }

  clearAuthRateLimit(limitKey);
  const token = await signSessionToken("frame", env.SESSION_SECRET, FRAME_TTL_SECONDS);
  const response = NextResponse.redirect(new URL("/marco", url.origin), 302);
  attachSessionCookie(response, FRAME_COOKIE, token, FRAME_TTL_SECONDS);
  return response;
}

export async function POST(request: Request) {
  const limitKey = `pair:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 5, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos de emparejamiento." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = pairSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Código requerido" }, { status: 400 });
  }

  const env = getServerEnv();
  const valid = await constantTimeEquals(parsed.data.code.trim(), env.FRAME_PAIR_SECRET);
  if (!valid) {
    return NextResponse.json({ error: "Código de emparejamiento incorrecto" }, { status: 401 });
  }

  clearAuthRateLimit(limitKey);
  const token = await signSessionToken("frame", env.SESSION_SECRET, FRAME_TTL_SECONDS);
  const response = NextResponse.json({ ok: true });
  attachSessionCookie(response, FRAME_COOKIE, token, FRAME_TTL_SECONDS);
  return response;
}
