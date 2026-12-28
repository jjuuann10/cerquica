import { NextResponse, type NextRequest } from "next/server";
import { FRAME_COOKIE, SENDER_COOKIE, verifySessionToken } from "./lib/auth";

export async function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const secret = process.env.SESSION_SECRET;

  if (pathname === "/marco" && searchParams.has("pair")) {
    if (secret) {
      const existingFrame = request.cookies.get(FRAME_COOKIE)?.value;
      if (await verifySessionToken(existingFrame, ["frame"], secret)) {
        return NextResponse.redirect(new URL("/marco", request.url));
      }
    }
    const pairCode = searchParams.get("pair") ?? "";
    const target = new URL(`/api/auth/pair?pair=${encodeURIComponent(pairCode)}`, request.url);
    return NextResponse.redirect(target);
  }

  if (!secret) {
    if (pathname.startsWith("/enviar") && pathname !== "/enviar/login") {
      return NextResponse.redirect(new URL("/enviar/login", request.url));
    }
    if (pathname === "/") {
      return NextResponse.redirect(new URL("/enviar/login", request.url));
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/enviar") && pathname !== "/enviar/login") {
    const token = request.cookies.get(SENDER_COOKIE)?.value;
    const valid = await verifySessionToken(token, ["sender"], secret);
    if (!valid) {
      return NextResponse.redirect(new URL("/enviar/login", request.url));
    }
  }

  if (pathname === "/") {
    const frameToken = request.cookies.get(FRAME_COOKIE)?.value;
    if (await verifySessionToken(frameToken, ["frame"], secret)) {
      return NextResponse.redirect(new URL("/marco", request.url));
    }
    const senderToken = request.cookies.get(SENDER_COOKIE)?.value;
    if (await verifySessionToken(senderToken, ["sender"], secret)) {
      return NextResponse.redirect(new URL("/enviar", request.url));
    }
    return NextResponse.redirect(new URL("/enviar/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/marco", "/enviar/:path*"],
};
