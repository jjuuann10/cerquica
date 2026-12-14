import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  getSessionSecret,
  parseCookies,
  SENDER_COOKIE,
  SENDER_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import { checkAuthRateLimit, clearAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

const signupAndJoinSchema = z.object({
  mode: z.enum(["signup", "login"]).optional(),
  username: z
    .string()
    .trim()
    .min(2, "El usuario debe tener al menos 2 caracteres")
    .max(32)
    .regex(/^[a-zA-Z0-9._-]+$/, "Solo letras, números, punto, guion y guion bajo"),
  displayName: z.string().trim().min(1, "Tu nombre es obligatorio").max(40).optional(),
  password: z.string().min(6, "La contraseña debe tener al menos 6 caracteres").max(128),
});

export async function POST(request: Request, context: { params: Promise<{ code: string }> }) {
  const limitKey = `invite_accept:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 10, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos. Espera unos minutos." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const { code } = await context.params;
  const { repo } = getRuntime();
  const frame = await repo.findFrameByInviteCode(code.trim());
  if (!frame) {
    return NextResponse.json({ error: "Esta invitación no existe o ha sido reemplazada" }, { status: 404 });
  }

  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));
  const existingSession = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);

  // Case 1: Already logged-in user accepts invite in 1 click
  if (existingSession?.userId) {
    const user = await repo.getUserById(existingSession.userId);
    if (user) {
      await repo.addHomeMember(frame.id, user.id, "member");
      clearAuthRateLimit(limitKey);
      return NextResponse.json({
        ok: true,
        frameId: frame.id,
        frameName: frame.name,
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          isInstanceAdmin: user.isInstanceAdmin,
        },
      });
    }
  }

  // Case 2: Unauthenticated visitor signs up (or logs into existing account) via the invite link
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Introduce tus datos para unirte" }, { status: 400 });
  }

  const parsed = signupAndJoinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const mode = parsed.data.mode ?? "signup";
  let user = await repo.getUserByUsername(parsed.data.username);

  if (mode === "login") {
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      return NextResponse.json({ error: "Usuario o contraseña incorrectos" }, { status: 401 });
    }
  } else {
    if (user) {
      return NextResponse.json(
        { error: "Ese nombre de usuario ya existe. Si es tu cuenta, inicia sesión para unirte." },
        { status: 409 }
      );
    }
    if (!parsed.data.displayName?.trim()) {
      return NextResponse.json({ error: "Tu nombre visible es obligatorio" }, { status: 400 });
    }
    const passwordHash = await hashPassword(parsed.data.password);
    user = await repo.createUser({
      username: parsed.data.username,
      displayName: parsed.data.displayName.trim(),
      passwordHash,
      isInstanceAdmin: false,
    });
  }

  await repo.addHomeMember(frame.id, user.id, "member");
  clearAuthRateLimit(limitKey);

  const token = await signSessionToken("sender", secret, SENDER_TTL_SECONDS, undefined, undefined, user.id);
  const response = NextResponse.json(
    {
      ok: true,
      frameId: frame.id,
      frameName: frame.name,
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
