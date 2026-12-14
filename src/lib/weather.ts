export interface WeatherInfo {
  city: string;
  tempC: number;
  icon: "sun" | "moon" | "cloud" | "fog" | "rain" | "snow" | "storm";
  description: string;
}

export interface GeocodeResult {
  name: string;
  label: string;
  lat: number;
  lon: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000;
const weatherCache = new Map<string, { data: WeatherInfo; expiresAt: number }>();
const reverseGeoCache = new Map<string, { data: GeocodeResult | null; expiresAt: number }>();

export function clearWeatherCache(): void {
  weatherCache.clear();
  reverseGeoCache.clear();
}

function mapWmoCode(code: number, isDay: boolean): { icon: WeatherInfo["icon"]; description: string } {
  if (code <= 1) return { icon: isDay ? "sun" : "moon", description: isDay ? "Despejado" : "Noche despejada" };
  if (code <= 3) return { icon: "cloud", description: "Nublado" };
  if (code === 45 || code === 48) return { icon: "fog", description: "Niebla" };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { icon: "rain", description: "Lluvia" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: "snow", description: "Nieve" };
  if (code >= 95) return { icon: "storm", description: "Tormenta" };
  return { icon: "cloud", description: "Nublado" };
}

export async function getWeatherForCoords(
  lat: number,
  lon: number,
  city: string,
  fetcher: typeof fetch = fetch
): Promise<WeatherInfo | null> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${city}`;
  const cached = weatherCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      lat
    )}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code,is_day&timezone=auto`;
    const res = await fetcher(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    const temp = json.current?.temperature_2m;
    const code = json.current?.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") return null;

    const mapped = mapWmoCode(code, json.current?.is_day !== 0);
    const data: WeatherInfo = {
      city,
      tempC: Math.round(temp),
      icon: mapped.icon,
      description: mapped.description,
    };
    weatherCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  } catch {
    return null;
  }
}

export async function geocodeCity(query: string, fetcher: typeof fetch = fetch): Promise<GeocodeResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=6&language=es&format=json`;
    const res = await fetcher(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: { name?: string; admin1?: string; country?: string; latitude?: number; longitude?: number }[];
    };
    return (json.results ?? [])
      .filter((r) => typeof r.name === "string" && typeof r.latitude === "number" && typeof r.longitude === "number")
      .map((r) => {
        const parts = [r.name, r.admin1, r.country].filter((p): p is string => Boolean(p && p.trim()));
        return {
          name: r.name as string,
          label: parts.join(", "),
          lat: r.latitude as number,
          lon: r.longitude as number,
        };
      });
  } catch {
    return [];
  }
}

export async function reverseGeocodeCoords(
  lat: number,
  lon: number,
  fetcher: typeof fetch = fetch
): Promise<GeocodeResult | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = reverseGeoCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lon)}&zoom=10&accept-language=es`;
    const res = await fetcher(url, {
      headers: { "User-Agent": "Cerquica/1.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      name?: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        municipality?: string;
        county?: string;
        state?: string;
        country?: string;
      };
    };
    const addr = json.address;
    const name =
      addr?.city ??
      addr?.town ??
      addr?.village ??
      addr?.municipality ??
      addr?.county ??
      addr?.state ??
      json.name ??
      null;
    if (!name || !name.trim()) {
      reverseGeoCache.set(key, { data: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }
    const labelParts = [name.trim(), addr?.country].filter((p): p is string => Boolean(p && p.trim()));
    const result: GeocodeResult = {
      name: name.trim(),
      label: labelParts.join(", "),
      lat,
      lon,
    };
    reverseGeoCache.set(key, { data: result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  } catch {
    return null;
  }
}
