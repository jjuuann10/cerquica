import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFrameOrSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const seenSchema = z.object({
  memoryId: z.string().min(1),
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

  const parsed = seenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "memoryId requerido" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const memory = await repo.markMemorySeen(parsed.data.memoryId);
  if (!memory) {
    return NextResponse.json({ error: "Recuerdo no encontrado" }, { status: 404 });
  }
  return NextResponse.json({ memory });
}
