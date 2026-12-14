import { NextResponse } from "next/server";
import { getDevDemoStore, isLocalDemoEnabled } from "@/lib/dev-demo";

export async function GET(_request: Request, context: { params: Promise<{ key: string[] }> }) {
  if (!isLocalDemoEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { key } = await context.params;
  const fullKey = key.join("/");
  const { objects } = getDevDemoStore();
  const obj = objects.get(fullKey);
  if (!obj) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(obj.body), {
    status: 200,
    headers: {
      "Content-Type": obj.contentType,
      "Cache-Control": obj.cacheControl,
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export async function PUT(request: Request, context: { params: Promise<{ key: string[] }> }) {
  if (!isLocalDemoEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const { key } = await context.params;
  const fullKey = key.join("/");
  const buf = Buffer.from(await request.arrayBuffer());
  const { objects } = getDevDemoStore();
  objects.set(fullKey, {
    body: buf,
    contentType: request.headers.get("content-type") || "application/octet-stream",
    cacheControl: request.headers.get("cache-control") || "public, max-age=31536000, immutable",
  });
  return new NextResponse(null, { status: 200 });
}
