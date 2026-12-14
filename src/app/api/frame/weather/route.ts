import { NextResponse } from "next/server";
import { requireFrameOrSender } from "@/lib/auth";
import { getRuntime } from "@/lib/runtime";
import { getWeatherForCoords } from "@/lib/weather";

export async function GET(request: Request) {
  const denied = await requireFrameOrSender(request);
  if (denied) return denied;

  const { repo } = getRuntime();
  const settings = await repo.getSettings();
  if (settings.erasmusLat === null || settings.erasmusLon === null) {
    return NextResponse.json({ weather: null });
  }

  const weather = await getWeatherForCoords(settings.erasmusLat, settings.erasmusLon, settings.erasmusCity);
  return NextResponse.json({ weather });
}
