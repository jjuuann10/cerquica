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

const loginSchema = z.object({
  password: z.string().min(1),
});

export async function POST(request: Request) {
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

  const token = await signSessionToken("sender", env.SESSION_SECRET, SENDER_TTL_SECONDS);
  const response = NextResponse.json({ ok: true });
  attachSessionCookie(response, SENDER_COOKIE, token, SENDER_TTL_SECONDS);
  return response;
}
