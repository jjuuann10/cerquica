import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const uuidSchema = z.string().uuid();

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  const { id, userId } = await context.params;
  if (!uuidSchema.safeParse(id).success || !uuidSchema.safeParse(userId).success) {
    return NextResponse.json({ error: "Identificador inválido" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const access = await requireFrameAccess(repo, auth, id, "owner");
  if (access instanceof NextResponse) return access;

  const target = await repo.getMembership(id, userId);
  if (!target) {
    return NextResponse.json({ error: "Miembro no encontrado" }, { status: 404 });
  }
  if (target.role === "owner") {
    return NextResponse.json({ error: "No se puede expulsar al creador del hogar" }, { status: 400 });
  }

  await repo.removeHomeMember(id, userId);
  return NextResponse.json({ ok: true });
}
