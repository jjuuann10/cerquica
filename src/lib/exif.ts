import exifr from "exifr";
import { getMadridDateInput } from "./date-utils";

export interface PhotoExifData {
  capturedDate: string | null;
  lat: number | null;
  lon: number | null;
}

function parseExifDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : getMadridDateInput(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    // EXIF format "YYYY:MM:DD HH:MM:SS"
    const match = /^(\d{4}):(\d{2}):(\d{2})(?:\s+(\d{2}):(\d{2}):(\d{2}))?/.exec(trimmed);
    if (match) {
      const [, y, m, d, hh = "12", mm = "00", ss = "00"] = match;
      const parsed = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}`);
      return Number.isNaN(parsed.getTime()) ? `${y}-${m}-${d}` : getMadridDateInput(parsed);
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return getMadridDateInput(parsed);
    }
  }
  return null;
}

function isValidCoords(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

export async function extractPhotoExif(
  input: File | Blob | ArrayBuffer | Uint8Array
): Promise<PhotoExifData> {
  try {
    const parsed = (await exifr.parse(input, {
      gps: true,
      pick: [
        "DateTimeOriginal",
        "CreateDate",
        "ModifyDate",
        "GPSLatitude",
        "GPSLatitudeRef",
        "GPSLongitude",
        "GPSLongitudeRef",
      ],
    })) as Record<string, unknown> | undefined;

    const capturedDate =
      parseExifDate(parsed?.DateTimeOriginal) ??
      parseExifDate(parsed?.CreateDate) ??
      parseExifDate(parsed?.ModifyDate) ??
      null;

    let lat: number | null = null;
    let lon: number | null = null;

    if (isValidCoords(parsed?.latitude, parsed?.longitude)) {
      lat = Number((parsed.latitude as number).toFixed(5));
      lon = Number((parsed.longitude as number).toFixed(5));
    } else {
      const gps = (await exifr.gps(input).catch(() => null)) as
        | { latitude?: number; longitude?: number }
        | null;
      if (isValidCoords(gps?.latitude, gps?.longitude)) {
        lat = Number((gps.latitude as number).toFixed(5));
        lon = Number((gps.longitude as number).toFixed(5));
      }
    }

    return { capturedDate, lat, lon };
  } catch {
    return { capturedDate: null, lat: null, lon: null };
  }
}
