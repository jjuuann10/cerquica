import { NextResponse } from "next/server";
import { parseCookies, SENDER_COOKIE, verifySessionToken, getSessionSecret } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const admin = await repo.getInstanceAdmin();
  const needsBootstrap = !admin;
  const cookies = parseCookies(request.headers.get("cookie"));
  const session = await verifySessionToken(cookies[SENDER_COOKIE], ["sender"], getSessionSecret());

  if (!session) {
    return NextResponse.json(
      { user: null, needsBootstrap },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = session.userId ? await repo.getUserById(session.userId) : admin;
  return NextResponse.json(
    {
      user: user
        ? {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
            isInstanceAdmin: user.isInstanceAdmin,
          }
        : null,
      needsBootstrap,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
