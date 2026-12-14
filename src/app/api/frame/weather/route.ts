import { NextResponse } from "next/server";
import { resolveFrameAuth } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";
import { getWeatherForCoords } from "@/lib/weather";

export async function GET(request: Request) {
  const { repo } = getRuntime();
  const auth = await resolveFrameAuth(request, repo);
  if (auth instanceof NextResponse) return auth;

  const settings = await repo.getSettings(auth.frameId);
  if (settings.erasmusLat === null || settings.erasmusLon === null) {
    return NextResponse.json({ weather: null });
  }

  const weather = await getWeatherForCoords(settings.erasmusLat, settings.erasmusLon, settings.erasmusCity);
  return NextResponse.json({ weather });
}
