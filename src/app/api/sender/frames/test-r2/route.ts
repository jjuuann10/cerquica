import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { customR2ConfigSchema } from "@/lib/r2";
import { getRuntime } from "@/lib/runtime";

export async function POST(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido" }, { status: 400 });
  }

  const parsed = customR2ConfigSchema.safeParse(body);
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
