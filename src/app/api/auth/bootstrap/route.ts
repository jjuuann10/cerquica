import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  constantTimeEquals,
  SENDER_COOKIE,
  SENDER_TTL_SECONDS,
  signSessionToken,
} from "@/lib/auth";
import { hashPassword } from "@/lib/crypto";
import { getServerEnv } from "@/lib/env";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

const bootstrapSchema = z.object({
  setupPassword: z.string().min(1, "Clave de instalación requerida"),
  username: z
    .string()
    .trim()
    .min(2, "El usuario debe tener al menos 2 caracteres")
    .max(32)
    .regex(/^[a-zA-Z0-9._-]+$/, "Solo letras, números, punto, guion y guion bajo"),
  displayName: z.string().trim().min(1, "Tu nombre es obligatorio").max(40),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres").max(128),
});

export async function POST(request: Request) {
  const limitKey = `bootstrap:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 5, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = bootstrapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const existingAdmin = await repo.getInstanceAdmin();
  if (existingAdmin) {
    return NextResponse.json({ error: "La cuenta de administrador ya fue creada" }, { status: 409 });
  }

  const env = getServerEnv();
  const validSetup = await constantTimeEquals(parsed.data.setupPassword, env.SENDER_PASSWORD);
  if (!validSetup) {
    return NextResponse.json({ error: "Clave de instalación (SENDER_PASSWORD) incorrecta" }, { status: 401 });
  }

  const existingUsername = await repo.getUserByUsername(parsed.data.username);
  if (existingUsername) {
    return NextResponse.json({ error: "Ese nombre de usuario ya está en uso" }, { status: 409 });
  }

  clearAuthRateLimit(limitKey);
  const passwordHash = await hashPassword(parsed.data.password);
  const user = await repo.createUser({
    username: parsed.data.username,
    displayName: parsed.data.displayName,
    passwordHash,
    isInstanceAdmin: true,
  });
  await repo.claimExistingDataForAdmin(user.id);

  const token = await signSessionToken(
    "sender",
    env.SESSION_SECRET,
    SENDER_TTL_SECONDS,
    undefined,
    undefined,
    user.id
  );
  const response = NextResponse.json(
    {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        isInstanceAdmin: user.isInstanceAdmin,
      },
    },
    { status: 201 }
  );
  attachSessionCookie(response, SENDER_COOKIE, token, SENDER_TTL_SECONDS);
  return response;
}
