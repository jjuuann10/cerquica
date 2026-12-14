import { describe, expect, it } from "vitest";
import { dateInputToIso, formatMemoryMetaDate, getMadridDateInput, isoToMadridDateInput } from "./date-utils";

describe("date-utils", () => {
  it("formats Europe/Madrid YYYY-MM-DD correctly across UTC midnight", () => {
    // 2026-12-14T23:30:00Z is already 2026-12-15 00:30 CET in Europe/Madrid
    expect(getMadridDateInput(new Date("2026-12-14T23:30:00Z"))).toBe("2026-12-15");
    expect(isoToMadridDateInput("2026-12-25T10:00:00Z")).toBe("2026-12-25");
  });

  it("converts date picker strings to ISO while preserving unchanged timestamps and midday UTC for custom past dates", () => {
    const now = new Date("2026-12-14T15:30:00Z");
    const existing = "2026-12-10T09:15:00.000Z";

    expect(dateInputToIso("2026-12-10", existing, now)).toBe(existing);
    expect(dateInputToIso("2026-12-14", undefined, now)).toBe(now.toISOString());
    expect(dateInputToIso("2026-11-05", existing, now)).toBe("2026-11-05T12:00:00.000Z");
    expect(dateInputToIso("invalid-date", undefined, now)).toBeNull();
  });

  it("formats concise Spanish metadata dates", () => {
    const formatted = formatMemoryMetaDate("2026-12-25T12:00:00Z");
    expect(formatted).toMatch(/25.*dic.*2026/i);
  });
});
