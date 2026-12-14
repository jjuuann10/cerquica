import { NextResponse } from "next/server";
import { checkAuthRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request, context: { params: Promise<{ code: string }> }) {
  const limitKey = `invite_get:${getClientIp(request)}`;
  const rate = checkAuthRateLimit(limitKey, { maxAttempts: 20, windowMs: 15 * 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Demasiados intentos." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const { code } = await context.params;
  const cleanCode = code.trim();
  if (!cleanCode) {
    return NextResponse.json({ error: "Código de invitación inválido" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const frame = await repo.findFrameByInviteCode(cleanCode);
  if (!frame) {
    return NextResponse.json({ error: "Esta invitación no existe o ha caducado" }, { status: 404 });
  }

  const [settings, members] = await Promise.all([
    repo.getSettings(frame.id),
    repo.listFrameMembers(frame.id),
  ]);
  const owner = members.find((m) => m.role === "owner");

  return NextResponse.json({
    valid: true,
    frameId: frame.id,
    frameName: frame.name,
    recipientLabel: settings.recipientLabel,
    ownerName: owner?.displayName ?? settings.senderName,
  });
}
