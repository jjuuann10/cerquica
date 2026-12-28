import { NextResponse } from "next/server";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  verifyChunkedUploadToken,
} from "@/lib/auth";
import {
  IMMUTABLE_CACHE_CONTROL,
  isAllowedMediaKey,
  MAX_CHUNKED_PROXY_UPLOAD_BYTES,
  resolveR2ForFrame,
  validateMediaMagicBytes,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const token = new URL(request.url).searchParams.get("token");
  const sessionSecret = getSessionSecret();
  const payload = await verifyChunkedUploadToken(token, sessionSecret);
  if (
    !payload ||
    !isAllowedMediaKey(payload.key) ||
    payload.totalBytes > MAX_CHUNKED_PROXY_UPLOAD_BYTES
  ) {
    return NextResponse.json({ error: "Token de subida inválido o caducado" }, { status: 400 });
  }

  let targetR2 = r2;
  if (payload.frameId) {
    const access = await requireFrameAccess(repo, auth, payload.frameId, "member");
    if (access instanceof NextResponse) return access;
    const frame = await repo.getFrameById(payload.frameId);
    if (!frame) {
      return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
    }
    targetR2 = resolveR2ForFrame(frame, r2, getEncryptionSecret(), sessionSecret).r2;
  } else if (auth.userId && !auth.isInstanceAdmin) {
    return NextResponse.json({ error: "Marco de destino requerido para la subida" }, { status: 403 });
  }

  if (!targetR2.putObject || !targetR2.getObjectBuffer) {
    return NextResponse.json({ error: "Ensamblaje de subida no disponible" }, { status: 501 });
  }

  const tempKeys = Array.from({ length: payload.chunkCount }, (_, i) => `tmp/${payload.uploadId}/${i}`);

  try {
    const parts = await Promise.all(tempKeys.map((k) => targetR2.getObjectBuffer!(k)));
    if (parts.some((p) => !p)) {
      return NextResponse.json({ error: "Faltan fragmentos de la subida; vuelve a intentarlo" }, { status: 400 });
    }
    const buffers = parts as Uint8Array[];
    const totalLength = buffers.reduce((sum, b) => sum + b.byteLength, 0);
    if (totalLength === 0 || totalLength > MAX_CHUNKED_PROXY_UPLOAD_BYTES) {
      return NextResponse.json({ error: "Tamaño final del archivo inválido" }, { status: 413 });
    }

    const merged = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of buffers) {
      merged.set(part, offset);
      offset += part.byteLength;
    }

    if (!validateMediaMagicBytes(merged, payload.contentType)) {
      return NextResponse.json(
        { error: "El archivo ensamblado no coincide con el formato declarado" },
        { status: 400 }
      );
    }

    await targetR2.putObject(payload.key, merged, payload.contentType, IMMUTABLE_CACHE_CONTROL);
    return NextResponse.json({ ok: true, key: payload.key, sizeBytes: totalLength });
  } catch (err) {
    console.warn(`[cerquica] Failed to assemble chunked upload ${payload.key}:`, err);
    return NextResponse.json({ error: "No se pudo ensamblar el archivo en almacenamiento" }, { status: 502 });
  } finally {
    void targetR2.deleteKeys(tempKeys);
  }
}
