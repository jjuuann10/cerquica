import { NextResponse } from "next/server";
import { requireSender } from "@/lib/auth";
import { reverseGeocodeCoords } from "@/lib/weather";

export async function GET(request: Request) {
  const denied = await requireSender(request);
  if (denied) return denied;

  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));

  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return NextResponse.json({ error: "Coordenadas inválidas" }, { status: 400 });
  }

  const place = await reverseGeocodeCoords(lat, lon);
  return NextResponse.json({ place });
}
