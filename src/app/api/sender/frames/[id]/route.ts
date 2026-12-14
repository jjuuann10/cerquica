import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const uuidSchema = z.string().uuid();
const renameSchema = z.object({
  name: z.string().trim().min(1, "El nombre no puede estar vacío").max(40),
});

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Nombre inválido" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const frame = await repo.renameFrame(id, parsed.data.name);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  return NextResponse.json({ frame });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const existing = await repo.getFrameById(id);
  if (!existing) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const { deleted, orphanMediaKeys } = await repo.deleteFrame(id);
  if (!deleted) {
    return NextResponse.json({ error: "No se puede eliminar el marco principal" }, { status: 400 });
  }

  if (orphanMediaKeys.length > 0) {
    try {
      await r2.deleteKeys(orphanMediaKeys);
    } catch (err) {
      console.warn("[cerquica] R2 deleteKeys threw during frame delete:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
