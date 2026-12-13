import { NextResponse } from "next/server";
import { getServerEnv } from "./env";

export const SENDER_COOKIE = "cerquica_sender";
export const FRAME_COOKIE = "cerquica_frame";
export const SENDER_TTL_SECONDS = 90 * 24 * 60 * 60;
export const FRAME_TTL_SECONDS = 365 * 24 * 60 * 60;

export type SessionRole = "sender" | "frame";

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
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<string> {
  const payload = JSON.stringify({ role, exp: nowSec + ttlSeconds });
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
): Promise<{ role: SessionRole } | null> {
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
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as { role?: unknown; exp?: unknown };
    if (
      (parsed.role !== "sender" && parsed.role !== "frame") ||
      typeof parsed.exp !== "number" ||
      parsed.exp <= nowSec
    ) {
      return null;
    }
    if (!expectedRoles.includes(parsed.role)) return null;
    return { role: parsed.role };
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

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || getServerEnv().SESSION_SECRET;
}

export async function requireSender(request: Request): Promise<NextResponse | null> {
  const secret = getSessionSecret();
  const cookies = parseCookies(request.headers.get("cookie"));
  const session = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], secret);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return null;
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
