import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveSenderAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const subscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url(),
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

  await repo.deletePushSubscription(parsed.data.endpoint);
  return NextResponse.json({ ok: true });
}
