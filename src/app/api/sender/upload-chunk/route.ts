import { NextResponse } from "next/server";
import {
  getEncryptionSecret,
  getSessionSecret,
  requireFrameAccess,
  resolveSenderAuth,
  verifyChunkedUploadToken,
} from "@/lib/auth";
import {
  isAllowedMediaKey,
  MAX_CHUNKED_PROXY_UPLOAD_BYTES,
  PROXY_CHUNK_BYTES,
  resolveR2ForFrame,
} from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function PUT(request: Request) {
  const { repo, r2 } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const rawIndex = url.searchParams.get("index");
  const chunkIndex = rawIndex !== null ? Number(rawIndex) : NaN;

  const sessionSecret = getSessionSecret();
  const payload = await verifyChunkedUploadToken(token, sessionSecret);
  if (
    !payload ||
    !isAllowedMediaKey(payload.key) ||
    payload.totalBytes > MAX_CHUNKED_PROXY_UPLOAD_BYTES ||
    payload.chunkSizeBytes > PROXY_CHUNK_BYTES ||
    !Number.isInteger(chunkIndex) ||
    chunkIndex < 0 ||
    chunkIndex >= payload.chunkCount
  ) {
    return NextResponse.json({ error: "Parámetros de fragmento inválidos" }, { status: 400 });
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
    return NextResponse.json({ error: "Subida fragmentada no disponible" }, { status: 501 });
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > payload.chunkSizeBytes) {
      return NextResponse.json({ error: "Fragmento demasiado grande" }, { status: 413 });
    }
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) {
    return NextResponse.json({ error: "Fragmento vacío" }, { status: 400 });
  }
  if (bytes.byteLength > payload.chunkSizeBytes) {
    return NextResponse.json({ error: "Fragmento demasiado grande" }, { status: 413 });
  }

  const tempKey = `tmp/${payload.uploadId}/${chunkIndex}`;
  try {
    await targetR2.putObject(tempKey, bytes, "application/octet-stream", "no-store");
    return NextResponse.json({ ok: true, index: chunkIndex });
  } catch (err) {
    console.warn(`[cerquica] Failed to upload temp chunk ${tempKey}:`, err);
    return NextResponse.json({ error: "No se pudo subir el fragmento al almacenamiento" }, { status: 502 });
  }
}
