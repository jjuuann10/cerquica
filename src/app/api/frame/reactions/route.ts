import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveFrameAuth } from "@/lib/auth";
import { notifyMissYou } from "@/lib/notifications";
import { getRuntime } from "@/lib/runtime";

const reactionSchema = z.object({
  kind: z.enum(["miss_you", "heart"]),
  memoryId: z.string().uuid().nullable().optional(),
  fromMember: z.string().trim().max(40).nullable().optional(),
});

export async function POST(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = reactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos de reacción inválidos" }, { status: 400 });
  }

  let scopedMemory = null;
  if (parsed.data.memoryId) {
    const found = await repo.getMemoryById(parsed.data.memoryId);
    if (!found || (found.frameId && found.frameId !== auth.frameId)) {
      return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
    }
    scopedMemory = found;
  }

  const [settings, reaction] = await Promise.all([
    repo.getSettings(auth.frameId),
    repo.createReaction({
      frameId: auth.frameId,
      kind: parsed.data.kind,
      memoryId: scopedMemory ? scopedMemory.id : null,
      fromMember: parsed.data.fromMember || null,
    }),
  ]);

  const { notified, throttled, delivered, total } =
    parsed.data.kind === "miss_you"
      ? await notifyMissYou(repo, {
          frameId: auth.frameId,
          reactionId: reaction.id,
          senderName: settings.senderName,
          recipientLabel: settings.recipientLabel,
          fromMember: reaction.fromMember,
          caption: scopedMemory?.caption ?? scopedMemory?.location ?? null,
        })
      : { notified: false, throttled: false, delivered: 0, total: 0 };

  return NextResponse.json({ reaction, notified, throttled, delivered, total }, { status: 201 });
}
