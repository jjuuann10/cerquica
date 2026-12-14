import { NextResponse } from "next/server";
import { z } from "zod";
import { requireFrameAccess, resolveSenderAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

const uuidSchema = z.string().uuid();
const memberActionSchema = z.object({
  action: z.enum(["regenerate_invite", "leave"]),
});

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Identificador de marco inválido" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const access = await requireFrameAccess(repo, auth, id, "member");
  if (access instanceof NextResponse) return access;

  const [frame, members] = await Promise.all([
    repo.getFrameById(id),
    repo.listFrameMembers(id),
  ]);
  if (!frame) {
    return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
  }

  return NextResponse.json({
    role: access.role,
    inviteCode: access.role === "owner" ? (frame.inviteCode ?? null) : null,
    members: members.map((m) => ({
      userId: m.userId,
      username: m.username,
      displayName: m.displayName,
      role: m.role,
      createdAt: m.createdAt,
    })),
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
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

  const parsed = memberActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Acción inválida" }, { status: 400 });
  }

  const { repo } = getRuntime();
  const auth = await resolveSenderAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  if (parsed.data.action === "regenerate_invite") {
    const access = await requireFrameAccess(repo, auth, id, "owner");
    if (access instanceof NextResponse) return access;
    const inviteCode = await repo.regenerateInviteCode(id);
    if (!inviteCode) {
      return NextResponse.json({ error: "Marco no encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, inviteCode });
  }

  // action === "leave"
  if (!auth.userId) {
    return NextResponse.json({ error: "No puedes abandonar un marco sin cuenta de usuario" }, { status: 400 });
  }
  const access = await requireFrameAccess(repo, auth, id, "member");
  if (access instanceof NextResponse) return access;
  if (access.role === "owner") {
    return NextResponse.json(
      { error: "El creador no puede abandonar su propio hogar (puedes eliminarlo desde Gestionar)" },
      { status: 400 }
    );
  }
  await repo.removeHomeMember(id, auth.userId);
  return NextResponse.json({ ok: true });
}
