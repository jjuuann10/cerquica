import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionSecret, requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { encryptJsonSecret } from "@/lib/crypto";
import { resolveR2ForFrame } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

const uuidSchema = z.string().uuid();
const r2ConfigSchema = z.object({
  accountId: z.string().trim().min(4).max(100),
  bucketName: z.string().trim().min(2).max(100),
  accessKeyId: z.string().trim().min(4).max(150),
  secretAccessKey: z.string().trim().min(4).max(200),
});

const patchFrameSchema = z
  .object({
    name: z.string().trim().min(1, "El nombre no puede estar vacío").max(40).optional(),
    r2Config: r2ConfigSchema.nullable().optional(),
  })
  .refine((d) => d.name !== undefined || d.r2Config !== undefined, {
    message: "Debe enviarse un cambio",
  });

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const parsed = patchFrameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const { repo, verifyCustomR2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const access = await requireFrameAccess(repo, auth, id, "owner");
  if (access instanceof NextResponse) return access;

  let frame = await repo.getFrameById(id);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  if (parsed.data.name !== undefined) {
    frame = await repo.renameFrame(id, parsed.data.name);
  }

  if (parsed.data.r2Config !== undefined) {
    if (parsed.data.r2Config === null) {
      if (!auth.isInstanceAdmin) {
        return NextResponse.json(
          { error: "Solo el administrador de la instancia puede usar el almacenamiento R2 por defecto" },
          { status: 403 }
        );
      }
      frame = await repo.updateFrameR2Config(id, null);
    } else {
      const check = await verifyCustomR2(parsed.data.r2Config);
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 });
      }
      const enc = encryptJsonSecret(parsed.data.r2Config, getSessionSecret());
      frame = await repo.updateFrameR2Config(id, enc);
    }
  }

  return NextResponse.json({ frame });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const access = await requireFrameAccess(repo, auth, id, "owner");
  if (access instanceof NextResponse) return access;

  const existing = await repo.getFrameById(id);
  if (!existing) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const frameR2 = resolveR2ForFrame(existing, r2, getSessionSecret());
  const { deleted, orphanMediaKeys } = await repo.deleteFrame(id);
  if (!deleted) {
    return NextResponse.json({ error: "No se puede eliminar el marco principal" }, { status: 400 });
  }

  if (orphanMediaKeys.length > 0) {
    try {
      await frameR2.r2.deleteKeys(orphanMediaKeys);
    } catch (err) {
      console.warn("[cerquica] R2 deleteKeys threw during frame delete:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
