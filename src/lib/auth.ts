import { NextResponse } from "next/server";
import type { CerquicaRepository, HomeRole, UserRecord } from "@/db/repository";
import { getServerEnv } from "./env";

export const SENDER_COOKIE = "cerquica_sender";
export const FRAME_COOKIE = "cerquica_frame";
export const SENDER_TTL_SECONDS = 90 * 24 * 60 * 60;
export const FRAME_TTL_SECONDS = 365 * 24 * 60 * 60;

export type SessionRole = "sender" | "frame";
export type FrameR2Mode = "instance" | "custom";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

function bytesEqualConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function constantTimeEquals(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return bytesEqualConstantTime(new Uint8Array(da), new Uint8Array(db));
}

export async function signSessionToken(
  role: SessionRole,
  secret: string,
  ttlSeconds: number,
  nowSec: number = Math.floor(Date.now() / 1000),
  frameId?: string,
  userId?: string,
  r2Mode?: FrameR2Mode
): Promise<string> {
  const payload = JSON.stringify({
    role,
    exp: nowSec + ttlSeconds,
    ...(frameId ? { frameId } : {}),
    ...(userId ? { userId } : {}),
    ...(r2Mode ? { r2Mode } : {}),
  });
  const encodedPayload = toBase64Url(encoder.encode(payload));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifySessionToken(
  token: string | undefined,
  expectedRoles: SessionRole[],
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<{ role: SessionRole; frameId?: string; userId?: string; r2Mode?: FrameR2Mode } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  const sigBytes = fromBase64Url(encodedSig);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  if (!bytesEqualConstantTime(sigBytes, new Uint8Array(expectedSigBuf))) return null;

  const payloadBytes = fromBase64Url(encodedPayload);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      role?: unknown;
      exp?: unknown;
      frameId?: unknown;
      userId?: unknown;
      r2Mode?: unknown;
    };
    if (
      (parsed.role !== "sender" && parsed.role !== "frame") ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    if (!expectedRoles.includes(parsed.role)) return null;
    const frameId =
      typeof parsed.frameId === "string" && UUID_REGEX.test(parsed.frameId) ? parsed.frameId : undefined;
    const userId =
      typeof parsed.userId === "string" && UUID_REGEX.test(parsed.userId) ? parsed.userId : undefined;
    const r2Mode =
      parsed.r2Mode === "instance" || parsed.r2Mode === "custom" ? parsed.r2Mode : undefined;
    return {
      role: parsed.role,
      ...(frameId ? { frameId } : {}),
      ...(userId ? { userId } : {}),
      ...(r2Mode ? { r2Mode } : {}),
    };
  } catch {
    return null;
  }
}

export interface UploadProxyTokenPayload {
  key: string;
  frameId?: string;
  contentType: string;
  maxBytes: number;
  exp: number;
}

export async function signUploadProxyToken(
  payload: Omit<UploadProxyTokenPayload, "exp">,
  secret: string,
  ttlSeconds: number = 600,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<string> {
  const full: UploadProxyTokenPayload = {
    key: payload.key,
    ...(payload.frameId ? { frameId: payload.frameId } : {}),
    contentType: payload.contentType,
    maxBytes: payload.maxBytes,
    exp: nowSec + ttlSeconds,
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(full)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifyUploadProxyToken(
  token: string | null | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<UploadProxyTokenPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  const sigBytes = fromBase64Url(encodedSig);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  if (!bytesEqualConstantTime(sigBytes, new Uint8Array(expectedSigBuf))) return null;

  const payloadBytes = fromBase64Url(encodedPayload);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<UploadProxyTokenPayload>;
    if (
      typeof parsed.key !== "string" ||
      typeof parsed.contentType !== "string" ||
      typeof parsed.maxBytes !== "number" ||
      !Number.isFinite(parsed.maxBytes) ||
      parsed.maxBytes <= 0 ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    const frameId =
      typeof parsed.frameId === "string" && UUID_REGEX.test(parsed.frameId) ? parsed.frameId : undefined;
    return {
      key: parsed.key,
      ...(frameId ? { frameId } : {}),
      contentType: parsed.contentType,
      maxBytes: parsed.maxBytes,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export interface ChunkedUploadTokenPayload {
  uploadId: string;
  key: string;
  frameId?: string;
  contentType: string;
  totalBytes: number;
  chunkSizeBytes: number;
  chunkCount: number;
  exp: number;
}

export async function signChunkedUploadToken(
  payload: Omit<ChunkedUploadTokenPayload, "exp">,
  secret: string,
  ttlSeconds: number = 900,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<string> {
  const full: ChunkedUploadTokenPayload = {
    uploadId: payload.uploadId,
    key: payload.key,
    ...(payload.frameId ? { frameId: payload.frameId } : {}),
    contentType: payload.contentType,
    totalBytes: payload.totalBytes,
    chunkSizeBytes: payload.chunkSizeBytes,
    chunkCount: payload.chunkCount,
    exp: nowSec + ttlSeconds,
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(full)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

export async function verifyChunkedUploadToken(
  token: string | null | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<ChunkedUploadTokenPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  const sigBytes = fromBase64Url(encodedSig);
  if (!sigBytes) return null;

  const key = await importHmacKey(secret);
  const expectedSigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(encodedPayload));
  if (!bytesEqualConstantTime(sigBytes, new Uint8Array(expectedSigBuf))) return null;

  const payloadBytes = fromBase64Url(encodedPayload);
  if (!payloadBytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as Partial<ChunkedUploadTokenPayload>;
    if (
      typeof parsed.uploadId !== "string" ||
      !UUID_REGEX.test(parsed.uploadId) ||
      typeof parsed.key !== "string" ||
      typeof parsed.contentType !== "string" ||
      typeof parsed.totalBytes !== "number" ||
      !Number.isSafeInteger(parsed.totalBytes) ||
      parsed.totalBytes <= 0 ||
      typeof parsed.chunkSizeBytes !== "number" ||
      !Number.isSafeInteger(parsed.chunkSizeBytes) ||
      parsed.chunkSizeBytes <= 0 ||
      typeof parsed.chunkCount !== "number" ||
      !Number.isSafeInteger(parsed.chunkCount) ||
      parsed.chunkCount <= 0 ||
      parsed.chunkCount > 32 ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    const frameId =
      typeof parsed.frameId === "string" && UUID_REGEX.test(parsed.frameId) ? parsed.frameId : undefined;
    return {
      uploadId: parsed.uploadId,
      key: parsed.key,
      ...(frameId ? { frameId } : {}),
      contentType: parsed.contentType,
      totalBytes: parsed.totalBytes,
      chunkSizeBytes: parsed.chunkSizeBytes,
      chunkCount: parsed.chunkCount,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const map: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

export function attachSessionCookie(
  response: NextResponse,
  name: string,
  token: string,
  maxAgeSeconds: number
): void {
  response.cookies.set({
    name,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || getServerEnv().SESSION_SECRET;
}

/**
 * Dedicated key for encrypting BYO-R2 credentials at rest in Postgres.
 * Falls back to SESSION_SECRET if ENCRYPTION_KEY is not configured yet,
 * so rotating SESSION_SECRET does not break stored BYO-R2 buckets once separated.
 */
export function getEncryptionSecret(): string {
  return process.env.ENCRYPTION_KEY?.trim() || getSessionSecret();
}

export interface SenderAuthContext {
  userId: string | null;
  user: UserRecord | null;
  isInstanceAdmin: boolean;
}

export async function requireSender(request: Request): Promise<NextResponse | null> {
  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));
  const session = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return null;
}

export async function resolveSenderAuth(
  request: Request,
  repo: CerquicaRepository
): Promise<SenderAuthContext | NextResponse> {
  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));
  const session = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);
  if (!session) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (session.userId) {
    const user = await repo.getUserById(session.userId);
    if (!user) {
      return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });
    }
    return { userId: user.id, user, isInstanceAdmin: user.isInstanceAdmin };
  }
  // Backward compatibility: legacy sender cookie without userId binds to instanceAdmin if bootstrapped
  const admin = await repo.getInstanceAdmin();
  if (admin) {
    return { userId: admin.id, user: admin, isInstanceAdmin: true };
  }
  return { userId: null, user: null, isInstanceAdmin: true };
}

export async function requireFrameAccess(
  repo: CerquicaRepository,
  auth: SenderAuthContext,
  frameId: string,
  requiredRole: HomeRole = "member"
): Promise<{ role: HomeRole } | NextResponse> {
  if (!auth.userId) {
    // Legacy pre-bootstrap session has owner access to all frames
    return { role: "owner" };
  }
  const membership = await repo.getMembership(frameId, auth.userId);
  if (!membership) {
    return NextResponse.json({ error: "No tienes acceso a este marco" }, { status: 403 });
  }
  if (requiredRole === "owner" && membership.role !== "owner") {
    return NextResponse.json({ error: "Solo el creador del marco puede realizar esta acción" }, { status: 403 });
  }
  return { role: membership.role };
}

export async function requireFrameOrSender(request: Request): Promise<NextResponse | null> {
  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));
  const frameSession = await verifySessionToken(cookies[FRAME_COOKIE], ["frame"], secret);
  if (frameSession) return null;
  const senderSession = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);
  if (senderSession) return null;
  return NextResponse.json({ error: "Marco sin vincular" }, { status: 401 });
}

export async function resolveFrameAuth(
  request: Request,
  repo: CerquicaRepository
): Promise<{ role: SessionRole; frameId: string; userId?: string; r2Mode?: FrameR2Mode } | NextResponse> {
  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));

  const frameSession = await verifySessionToken(cookies[FRAME_COOKIE], ["frame"], secret);
  if (frameSession) {
    const frameId = frameSession.frameId ?? (await repo.getDefaultFrame()).id;
    return { role: "frame", frameId, ...(frameSession.r2Mode ? { r2Mode: frameSession.r2Mode } : {}) };
  }

  const senderSession = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);
  if (senderSession) {
    const requestedFrameId = new URL(request.url).searchParams.get("frameId")?.trim() || null;
    let targetFrameId: string;
    if (requestedFrameId) {
      if (!UUID_REGEX.test(requestedFrameId)) {
        return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
      }
      const frame = await repo.getFrameById(requestedFrameId);
      if (!frame) {
        return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
      }
      targetFrameId = frame.id;
    } else if (senderSession.userId) {
      const userFrames = await repo.listFramesForUser(senderSession.userId);
      targetFrameId = userFrames[0]?.id ?? (await repo.getDefaultFrame()).id;
    } else {
      targetFrameId = (await repo.getDefaultFrame()).id;
    }

    if (senderSession.userId) {
      const membership = await repo.getMembership(targetFrameId, senderSession.userId);
      if (!membership) {
        return NextResponse.json({ error: "No tienes acceso a este marco" }, { status: 403 });
      }
    }
    return { role: "sender", frameId: targetFrameId, ...(senderSession.userId ? { userId: senderSession.userId } : {}) };
  }

  return NextResponse.json({ error: "Marco sin vincular" }, { status: 401 });
}

export async function resolveSenderFrameId(
  request: Request,
  repo: CerquicaRepository,
  auth?: SenderAuthContext
): Promise<string | NextResponse> {
  const requestedFrameId = new URL(request.url).searchParams.get("frameId")?.trim() || null;
  if (!requestedFrameId) {
    if (auth?.userId) {
      const userFrames = await repo.listFramesForUser(auth.userId);
      if (userFrames[0]) return userFrames[0].id;
    }
    const def = await repo.getDefaultFrame();
    return def.id;
  }
  if (!UUID_REGEX.test(requestedFrameId)) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }
  const frame = await repo.getFrameById(requestedFrameId);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }
  return frame.id;
}
