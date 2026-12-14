import { DEFAULT_TIMEZONE } from "./frame-logic";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getMadridDateInput(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function isoToMadridDateInput(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return getMadridDateInput();
  return getMadridDateInput(parsed);
}

/**
 * Converts a YYYY-MM-DD picker value into an ISO timestamp.
 * - Preserves `existingIso` when the chosen day matches the existing Madrid day.
 * - Uses `now` timestamp when the chosen day is today in Europe/Madrid so same-day uploads stay chronologically ordered.
 * - Uses midday UTC (12:00Z) for other days so Europe/Madrid never shifts calendar dates.
 */
export function dateInputToIso(
  dateInput: string,
  existingIso?: string,
  now: Date = new Date()
): string | null {
  const clean = dateInput.trim();
  if (!ISO_DATE_RE.test(clean)) return null;

  if (existingIso && isoToMadridDateInput(existingIso) === clean) {
    return existingIso;
  }
  if (clean === getMadridDateInput(now)) {
    return now.toISOString();
  }
  return `${clean}T12:00:00.000Z`;
}

export function formatMemoryMetaDate(iso: string): string {
  try {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return "";
    return new Intl.DateTimeFormat("es-ES", {
      timeZone: DEFAULT_TIMEZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(parsed);
  } catch {
    return "";
  }
}
