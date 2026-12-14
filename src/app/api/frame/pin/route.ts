import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFrameOrSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const pinSchema = z.object({
  mode: z.enum(["slideshow", "pinned"]),
  memoryId: z.string().uuid().nullable().optional(),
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

  const parsed = pinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const settings = await repo.updateSettings(
    {
      albumMode: parsed.data.mode,
      pinnedMemoryId: parsed.data.mode === "pinned" ? (parsed.data.memoryId ?? null) : null,
    },
    { bumpSync: false }
  );
  return NextResponse.json({ settings });
}
