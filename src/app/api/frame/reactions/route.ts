import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFrameOrSender } from "@/lib/auth";
import { notifyMissYou } from "@/lib/notifications";
import { getRuntime } from "@/lib/runtime";

const reactionSchema = z.object({
  kind: z.enum(["miss_you", "heart"]),
  memoryId: z.string().uuid().nullable().optional(),
  fromMember: z.string().trim().max(40).nullable().optional(),
});

export async function POST(request: Request) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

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

  const { repo } = getRuntime();
  const [settings, memory, reaction] = await Promise.all([
    repo.getSettings(),
    parsed.data.memoryId ? repo.getMemoryById(parsed.data.memoryId) : Promise.resolve(null),
    repo.createReaction({
      kind: parsed.data.kind,
      memoryId: parsed.data.memoryId ?? null,
      fromMember: parsed.data.fromMember || null,
    }),
  ]);

  const { notified, throttled } =
    parsed.data.kind === "miss_you"
      ? await notifyMissYou(repo, {
          senderName: settings.senderName,
          recipientLabel: settings.recipientLabel,
          fromMember: reaction.fromMember,
          caption: memory?.caption ?? memory?.location ?? null,
        })
      : { notified: false, throttled: false };

  return NextResponse.json({ reaction, notified, throttled }, { status: 201 });
}
