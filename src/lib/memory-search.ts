import type { MemoryRecord } from "@/db/repository";
import { formatMemoryMetaDate, isoToMadridDateInput } from "./date-utils";
import { DEFAULT_TIMEZONE } from "./frame-logic";

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function buildSearchableDateTokens(iso: string): string {
  const isoDay = isoToMadridDateInput(iso); // YYYY-MM-DD
  const [y, m, d] = isoDay.split("-");
  const europeanSlash = `${d}/${m}/${y}`;
  const europeanDash = `${d}-${m}-${y}`;
  const shortMonth = formatMemoryMetaDate(iso);

  let longMonth = "";
  try {
    longMonth = new Intl.DateTimeFormat("es-ES", {
      timeZone: DEFAULT_TIMEZONE,
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    longMonth = "";
  }

  return `${isoDay} ${europeanSlash} ${europeanDash} ${shortMonth} ${longMonth}`;
}

export function filterMemoriesByQuery(memories: MemoryRecord[], rawQuery: string): MemoryRecord[] {
  const normalizedQuery = normalizeText(rawQuery).trim();
  if (!normalizedQuery) return memories;

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  return memories.filter((m) => {
    const haystack = normalizeText(
      [m.caption ?? "", m.location ?? "", buildSearchableDateTokens(m.createdAt)].join(" ")
    );
    return terms.every((term) => haystack.includes(term));
  });
}
