import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveFrameAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const seenSchema = z.object({
  memoryId: z.string().uuid(),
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

  const parsed = seenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "memoryId requerido" }, { status: 400 });
  }

  const existing = await repo.getMemoryById(parsed.data.memoryId);
  if (!existing || (existing.frameId && existing.frameId !== auth.frameId)) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }

  const memory = await repo.markMemorySeen(parsed.data.memoryId);
  if (!memory) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }
  return NextResponse.json({ memory });
}
