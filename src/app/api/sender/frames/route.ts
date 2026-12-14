import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const createFrameSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio").max(40),
  recipientLabel: z.string().trim().min(1).max(40).optional(),
});

function resolveEffectivePairCode(pairCode: string, isDefault: boolean): string {
  if (isDefault && pairCode === "default") {
    return process.env.FRAME_PAIR_SECRET ?? "";
  }
  return pairCode;
}

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const frames = await repo.listFrames();
  const enriched = await Promise.all(
    frames.map(async (f) => {
      const settings = await repo.getSettings(f.id);
      return {
        ...f,
        effectivePairCode: resolveEffectivePairCode(f.pairCode, f.isDefault),
        recipientLabel: settings.recipientLabel,
        lastSeenFrameAt: settings.lastSeenFrameAt,
        albumMode: settings.albumMode,
        pinnedMemoryId: settings.pinnedMemoryId,
      };
    })
  );
  return NextResponse.json({ frames: enriched });
}

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = createFrameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const { frame, settings } = await repo.createFrame({
    name: parsed.data.name,
    recipientLabel: parsed.data.recipientLabel,
  });

  await publishSyncBestEffort(r2, settings.syncVersion, null, {
    frameId: frame.id,
    reloadNonce: settings.reloadNonce,
  });

  return NextResponse.json(
    {
      frame: {
        ...frame,
        effectivePairCode: resolveEffectivePairCode(frame.pairCode, frame.isDefault),
        recipientLabel: settings.recipientLabel,
        lastSeenFrameAt: settings.lastSeenFrameAt,
        albumMode: settings.albumMode,
        pinnedMemoryId: settings.pinnedMemoryId,
      },
      settings,
    },
    { status: 201 }
  );
}
