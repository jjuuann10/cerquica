import { NextResponse } from "next/server";
import { z } from "zod";
import { getEncryptionSecret, getSessionSecret, requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { encryptJsonSecret } from "@/lib/crypto";
import { customR2ConfigSchema, invalidateFrameR2Cache, resolveR2ForFrame } from "@/lib/r2";
import { getRuntime, publishSyncBestEffort } from "@/lib/runtime";

const uuidSchema = z.string().uuid();

const patchFrameSchema = z
  .object({
    name: z.string().trim().min(1, "El nombre no puede estar vacío").max(40).optional(),
    r2Config: customR2ConfigSchema.nullable().optional(),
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

  const { repo, r2, verifyCustomR2 } = getRuntime();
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
    const encSecret = getEncryptionSecret();
    const fallbackSecret = getSessionSecret();
    const prevR2 = resolveR2ForFrame(frame, r2, encSecret, fallbackSecret).r2;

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
      const enc = encryptJsonSecret(parsed.data.r2Config, encSecret);
      frame = await repo.updateFrameR2Config(id, enc);
    }

    // Invalidate sync cache and notify paired frames on the previous R2 to reload & refresh r2Mode cookie
    invalidateFrameR2Cache(id);
    const { syncVersion, reloadNonce } = await repo.triggerRemoteReload(id);
    const nextR2 = resolveR2ForFrame(frame, r2, encSecret, fallbackSecret).r2;
    await Promise.all([
      publishSyncBestEffort(prevR2, syncVersion, null, { frameId: id, reloadNonce }),
      nextR2 !== prevR2
        ? publishSyncBestEffort(nextR2, syncVersion, null, { frameId: id, reloadNonce })
        : Promise.resolve(),
    ]);
  }

  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  const r2Info = resolveR2ForFrame(frame, r2, getEncryptionSecret(), getSessionSecret());
  return NextResponse.json({
    frame: {
      id: frame.id,
      name: frame.name,
      pairCode: frame.pairCode,
      inviteCode: frame.inviteCode ?? null,
      isDefault: frame.isDefault,
      hasCustomR2: r2Info.hasCustomR2,
      storageGroup: r2Info.storageGroup,
      bucketLabel: r2Info.bucketLabel,
      createdAt: frame.createdAt,
    },
  });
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

  const frameR2 = resolveR2ForFrame(existing, r2, getEncryptionSecret(), getSessionSecret());
  const { deleted, orphanMediaKeys } = await repo.deleteFrame(id);
  if (!deleted) {
    return NextResponse.json({ error: "No se puede eliminar el marco principal" }, { status: 400 });
  }
  invalidateFrameR2Cache(id);

  if (orphanMediaKeys.length > 0) {
    try {
      await frameR2.r2.deleteKeys(orphanMediaKeys);
    } catch (err) {
      console.warn("[cerquica] R2 deleteKeys threw during frame delete:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
