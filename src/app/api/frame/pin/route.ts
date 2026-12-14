import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveFrameAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const pinSchema = z.object({
  mode: z.enum(["slideshow", "pinned"]),
  memoryId: z.string().uuid().nullable().optional(),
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

  const parsed = pinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  }

  const settings = await repo.updateSettings(
    {
      albumMode: parsed.data.mode,
      pinnedMemoryId: parsed.data.mode === "pinned" ? (parsed.data.memoryId ?? null) : null,
    },
    { bumpSync: false, frameId: auth.frameId }
  );
  return NextResponse.json({ settings });
}
