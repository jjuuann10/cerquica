import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";

export const DEFAULT_TIMEZONE = "Europe/Madrid";
export const COUNTDOWN_EVERY_N_MEMORIES = 5;
export const NIGHT_WAKE_DURATION_MS = 15 * 60 * 1000;

export type FrameModeResult = {
  mode: "welcome" | "night" | "gift_inbox" | "empty" | "frame";
  unreadQueue: MemoryRecord[];
  isMorningGift: boolean;
};

export type SlideshowItem =
  | { kind: "memory"; memory: MemoryRecord }
  | { kind: "countdown"; daysLeft: number };

function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

function getLocalMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

function getLocalIsoDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function isNightTime(
  now: Date,
  nightStart: string,
  nightEnd: string,
  timeZone: string = DEFAULT_TIMEZONE
): boolean {
  const startMin = parseTimeToMinutes(nightStart);
  const endMin = parseTimeToMinutes(nightEnd);
  if (startMin === endMin) return false;
  const currentMin = getLocalMinutes(now, timeZone);
  if (startMin > endMin) {
    return currentMin >= startMin || currentMin < endMin;
  }
  return currentMin >= startMin && currentMin < endMin;
}

export function calculateDaysUntilReturn(
  returnDate: string | null,
  now: Date,
  timeZone: string = DEFAULT_TIMEZONE
): number | null {
  if (!returnDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(returnDate.trim());
  if (!match) return null;
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const todayIso = getLocalIsoDate(now, timeZone);
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function getUnreadQueue(memories: MemoryRecord[]): MemoryRecord[] {
  return memories
    .filter((m) => m.seenAt === null)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function resolveFrameMode(
  settings: FrameSettingsRecord,
  memories: MemoryRecord[],
  now: Date = new Date(),
  options?: { wakeOverrideUntilMs?: number | null }
): FrameModeResult {
  const unreadQueue = getUnreadQueue(memories);
  const isMorningGift = unreadQueue.some((m) => m.forMorning);
  const isTemporarilyAwake =
    options?.wakeOverrideUntilMs != null && now.getTime() < options.wakeOverrideUntilMs;

  if (!settings.welcomeOpenedAt) {
    return { mode: "welcome", unreadQueue, isMorningGift };
  }
  if (isNightTime(now, settings.nightStart, settings.nightEnd) && !isTemporarilyAwake) {
    return { mode: "night", unreadQueue, isMorningGift };
  }
  if (unreadQueue.length > 0) {
    return { mode: "gift_inbox", unreadQueue, isMorningGift };
  }
  if (memories.length === 0) {
    return { mode: "empty", unreadQueue: [], isMorningGift: false };
  }
  return { mode: "frame", unreadQueue: [], isMorningGift: false };
}

export function buildSlideshowDeck(
  memories: MemoryRecord[],
  settings: Pick<FrameSettingsRecord, "albumMode" | "pinnedMemoryId" | "returnDate">,
  now: Date = new Date()
): SlideshowItem[] {
  if (memories.length === 0) return [];

  if (settings.albumMode === "pinned" && settings.pinnedMemoryId) {
    const pinned = memories.find((m) => m.id === settings.pinnedMemoryId);
    if (pinned) return [{ kind: "memory", memory: pinned }];
  }

  const daysLeft = calculateDaysUntilReturn(settings.returnDate, now);
  const shouldInsertCountdown = daysLeft !== null && daysLeft >= 0;

  const deck: SlideshowItem[] = [];
  memories.forEach((memory, index) => {
    deck.push({ kind: "memory", memory });
    if (shouldInsertCountdown && (index + 1) % COUNTDOWN_EVERY_N_MEMORIES === 0) {
      deck.push({ kind: "countdown", daysLeft });
    }
  });

  // If there are fewer than 5 memories total, still show countdown once at the end of the loop
  if (shouldInsertCountdown && memories.length < COUNTDOWN_EVERY_N_MEMORIES) {
    deck.push({ kind: "countdown", daysLeft });
  }

  return deck;
}
