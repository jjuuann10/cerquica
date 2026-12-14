import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearWeatherCache, geocodeCity, getWeatherForCoords, reverseGeocodeCoords } from "./weather";

beforeEach(() => {
  clearWeatherCache();
});

describe("Open-Meteo weather & geocoding", () => {
  it("maps Open-Meteo current weather to Spanish label and caches for 30 minutes", async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          current: { temperature_2m: 2.6, weather_code: 73, is_day: 1 },
        }),
        { status: 200 }
      )
    );

    const w1 = await getWeatherForCoords(50.06, 19.94, "Cracovia", fetcher as unknown as typeof fetch);
    const w2 = await getWeatherForCoords(50.06, 19.94, "Cracovia", fetcher as unknown as typeof fetch);

    expect(w1).toEqual({ city: "Cracovia", tempC: 3, icon: "snow", description: "Nieve" });
    expect(w2).toEqual(w1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("returns null gracefully when Open-Meteo fails or returns 500", async () => {
    const failFetch = vi.fn(async () => new Response("error", { status: 500 }));
    const res = await getWeatherForCoords(50.06, 19.94, "Cracovia", failFetch as unknown as typeof fetch);
    expect(res).toBeNull();
  });

  it("parses Open-Meteo geocoding results cleanly", async () => {
    const geoFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          results: [{ name: "Cracovia", admin1: "Pequeña Polonia", country: "Polonia", latitude: 50.0647, longitude: 19.945 }],
        }),
        { status: 200 }
      )
    );
    const list = await geocodeCity("Cracovia", geoFetch as unknown as typeof fetch);
    expect(list).toEqual([
      { name: "Cracovia", label: "Cracovia, Pequeña Polonia, Polonia", lat: 50.0647, lon: 19.945 },
    ]);
  });

  it("reverse geocodes coordinates to city name and caches by ~1km grid", async () => {
    const revFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          address: { city: "Cracovia", country: "Polonia" },
        }),
        { status: 200 }
      )
    );
    const r1 = await reverseGeocodeCoords(50.064, 19.941, revFetch as unknown as typeof fetch);
    const r2 = await reverseGeocodeCoords(50.063, 19.942, revFetch as unknown as typeof fetch);
    expect(r1).toEqual({
      name: "Cracovia",
      label: "Cracovia, Polonia",
      lat: 50.064,
      lon: 19.941,
    });
    expect(r2).toEqual(r1);
    expect(revFetch).toHaveBeenCalledTimes(1);
  });
});
