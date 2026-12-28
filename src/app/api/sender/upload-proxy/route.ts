import { NextResponse } from "next/server";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  verifyUploadProxyToken,
} from "@/lib/auth";
import {
  IMMUTABLE_CACHE_CONTROL,
  isAllowedMediaKey,
  MAX_PROXY_UPLOAD_BYTES,
  resolveR2ForFrame,
  validateMediaMagicBytes,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function PUT(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const token = new URL(request.url).searchParams.get("token");
  const sessionSecret = getSessionSecret();
  const payload = await verifyUploadProxyToken(token, sessionSecret);
  if (!payload || !isAllowedMediaKey(payload.key) || payload.maxBytes > MAX_PROXY_UPLOAD_BYTES) {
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

  if (!targetR2.putObject) {
    return NextResponse.json({ error: "Subida directa no disponible en este servidor" }, { status: 501 });
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > payload.maxBytes) {
      return NextResponse.json({ error: "El archivo supera el tamaño autorizado" }, { status: 413 });
    }
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json({ error: "Archivo vacío" }, { status: 400 });
  }
  if (bytes.byteLength > payload.maxBytes) {
    return NextResponse.json({ error: "El archivo supera el tamaño autorizado" }, { status: 413 });
  }
  if (!validateMediaMagicBytes(bytes, payload.contentType)) {
    return NextResponse.json({ error: "El contenido del archivo no coincide con el formato declarado" }, { status: 400 });
  }

  try {
    await targetR2.putObject(payload.key, bytes, payload.contentType, IMMUTABLE_CACHE_CONTROL);
    return NextResponse.json({ ok: true, key: payload.key });
  } catch (err) {
    console.warn(`[cerquica] Failed to proxy R2 upload ${payload.key}:`, err);
    return NextResponse.json({ error: "No se pudo guardar el archivo en almacenamiento" }, { status: 502 });
  }
}
