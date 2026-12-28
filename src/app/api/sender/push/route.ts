import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveSenderAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

function isSafePushEndpoint(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes(".")) return false;
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    // Reject IPv4 and IPv6 literals (loopback, RFC1918, cloud metadata endpoints)
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const pushEndpointSchema = z
  .string()
  .url()
  .max(2048)
  .refine(isSafePushEndpoint, "Endpoint Web Push no permitido (debe ser HTTPS público)");

const subscribeSchema = z.object({
  endpoint: pushEndpointSchema,
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(128),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: pushEndpointSchema,
});

export async function POST(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Suscripción Web Push inválida" }, { status: 400 });
  }

  const userAgent = request.headers.get("user-agent");
  await repo.upsertPushSubscription({
    userId: auth.userId,
    endpoint: parsed.data.endpoint,
    p256dh: parsed.data.keys.p256dh,
    auth: parsed.data.keys.auth,
    userAgent,
  });
  let prunedDuplicates = 0;
  if (auth.userId && userAgent) {
    prunedDuplicates = await repo.pruneDevicePushSubscriptions(auth.userId, parsed.data.endpoint, userAgent);
  }
  return NextResponse.json({ ok: true, prunedDuplicates });
}

export async function DELETE(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = unsubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Endpoint inválido" }, { status: 400 });
  }

  await repo.deletePushSubscription(parsed.data.endpoint, auth.userId);
  return NextResponse.json({ ok: true });
}
