import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const r2ConfigSchema = z.object({
  accountId: z.string().trim().min(4, "Account ID requerido").max(100),
  bucketName: z.string().trim().min(2, "Nombre del bucket requerido").max(100),
  accessKeyId: z.string().trim().min(4, "Access Key ID requerido").max(150),
  secretAccessKey: z.string().trim().min(4, "Secret Access Key requerido").max(200),
});

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = r2ConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Credenciales R2 inválidas" }, { status: 400 });
  }

  const { verifyCustomR2 } = getRuntime();
  const result = await verifyCustomR2(parsed.data);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
