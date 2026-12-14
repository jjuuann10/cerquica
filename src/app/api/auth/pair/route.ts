import { NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import {
  attachSessionCookie,
  constantTimeEquals,
  FRAME_COOKIE,
  FRAME_TTL_SECONDS,
  signSessionToken,
} from "@/lib/auth";
import { getServerEnv } from "@/lib/env";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

const pairSchema = z.object({
  code: z.string().min(1),
});

async function resolveFrameForPairCode(code: string): Promise<string | null> {
  const env = getServerEnv();
  if (await constantTimeEquals(code, env.FRAME_PAIR_SECRET)) {
    return DEFAULT_FRAME_ID;
  }
  const { repo } = getRuntime();
  const matched = await repo.findFrameByPairCode(code);
  if (matched && !(matched.isDefault && matched.pairCode === "default")) {
    return matched.id;
  }
  return null;
}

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

  const frameId = code ? await resolveFrameForPairCode(code) : null;
  if (!frameId) {
    return NextResponse.json({ error: "Código de emparejamiento inválido" }, { status: 401 });
  }

  clearAuthRateLimit(limitKey);
  const token = await signSessionToken("frame", env.SESSION_SECRET, FRAME_TTL_SECONDS, undefined, frameId);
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
  const frameId = await resolveFrameForPairCode(parsed.data.code.trim());
  if (!frameId) {
    return NextResponse.json({ error: "Código de emparejamiento incorrecto" }, { status: 401 });
  }

  clearAuthRateLimit(limitKey);
  const token = await signSessionToken("frame", env.SESSION_SECRET, FRAME_TTL_SECONDS, undefined, frameId);
  const response = NextResponse.json({ ok: true, frameId });
  attachSessionCookie(response, FRAME_COOKIE, token, FRAME_TTL_SECONDS);
  return response;
}
