import { desc, eq, sql } from "drizzle-orm";
import type { CerquicaDb } from "./index";
import { frameSettings, memories, pushSubscriptions, reactions } from "./schema";

export interface MemoryRecord {
  id: string;
  type: "photo" | "video" | "note";
  caption: string | null;
  location: string | null;
  locationLat: number | null;
  locationLon: number | null;
  mediaKey: string | null;
  thumbKey: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  forMorning: boolean;
  seenAt: string | null;
  createdAt: string;
}

export interface NewMemoryInput {
  type: "photo" | "video" | "note";
  caption?: string | null;
  location?: string | null;
  locationLat?: number | null;
  locationLon?: number | null;
  mediaKey?: string | null;
  thumbKey?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  forMorning?: boolean;
  createdAt?: string;
}

export interface ReactionRecord {
  id: string;
  memoryId: string | null;
  kind: "miss_you" | "heart";
  fromMember: string | null;
  createdAt: string;
}

export interface FrameSettingsRecord {
  id: number;
  senderName: string;
  recipientLabel: string;
  familyMembers: string[];
  setupCompleted: boolean;
  albumMode: "slideshow" | "pinned";
  pinnedMemoryId: string | null;
  slideshowIntervalSec: number;
  returnDate: string | null;
  erasmusCity: string;
  erasmusLat: number | null;
  erasmusLon: number | null;
  homeCity: string | null;
  homeLat: number | null;
  homeLon: number | null;
  nightStart: string;
  nightEnd: string;
  welcomeLetter: string;
  welcomeOpenedAt: string | null;
  lastSeenFrameAt: string | null;
  lastPushSentAt: string | null;
  syncVersion: number;
  updatedAt: string;
}

export type UpdateSettingsInput = Partial<
  Omit<FrameSettingsRecord, "id" | "syncVersion" | "updatedAt" | "lastSeenFrameAt" | "lastPushSentAt">
>;

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  createdAt: string;
}

export interface CerquicaRepository {
  getSettings(): Promise<FrameSettingsRecord>;
  updateSettings(patch: UpdateSettingsInput, options?: { bumpSync?: boolean }): Promise<FrameSettingsRecord>;
  listMemories(): Promise<MemoryRecord[]>;
  getMemoryById(id: string): Promise<MemoryRecord | null>;
  createMemory(input: NewMemoryInput): Promise<{ memory: MemoryRecord; syncVersion: number }>;
  updateMemory(
    id: string,
    patch: {
      caption?: string | null;
      location?: string | null;
      locationLat?: number | null;
      locationLon?: number | null;
      createdAt?: string;
    }
  ): Promise<{ memory: MemoryRecord | null; syncVersion?: number }>;
  deleteMemory(id: string): Promise<{ deleted: MemoryRecord | null; syncVersion?: number }>;
  markMemorySeen(id: string): Promise<MemoryRecord | null>;
  markWelcomeOpened(): Promise<FrameSettingsRecord>;
  touchFrameLastSeen(): Promise<void>;
  createReaction(input: { kind: "miss_you" | "heart"; memoryId?: string | null; fromMember?: string | null }): Promise<ReactionRecord>;
  listRecentReactions(limit?: number): Promise<ReactionRecord[]>;
  tryClaimPushSlot(cooldownSeconds: number, now?: Date): Promise<boolean>;
  upsertPushSubscription(sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null }): Promise<void>;
  deletePushSubscription(endpoint: string): Promise<void>;
  listPushSubscriptions(): Promise<PushSubscriptionRecord[]>;
}

const DEFAULT_WELCOME_LETTER =
  "A partir de hoy, esta es vuestra ventana a mi viaje. Cada vez que miréis el marco, estaré un poco más cerquica.";

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function mapMemoryRow(row: typeof memories.$inferSelect): MemoryRecord {
  return {
    id: row.id,
    type: row.type,
    caption: row.caption ?? null,
    location: row.location ?? null,
    locationLat: row.locationLat ?? null,
    locationLon: row.locationLon ?? null,
    mediaKey: row.mediaKey ?? null,
    thumbKey: row.thumbKey ?? null,
    mimeType: row.mimeType ?? null,
    width: row.width ?? null,
    height: row.height ?? null,
    durationSec: row.durationSec ?? null,
    forMorning: row.forMorning,
    seenAt: toIso(row.seenAt),
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapSettingsRow(row: typeof frameSettings.$inferSelect): FrameSettingsRecord {
  return {
    id: row.id,
    senderName: row.senderName,
    recipientLabel: row.recipientLabel,
    familyMembers: Array.isArray(row.familyMembers) ? row.familyMembers : [],
    setupCompleted: row.setupCompleted,
    albumMode: row.albumMode,
    pinnedMemoryId: row.pinnedMemoryId ?? null,
    slideshowIntervalSec: row.slideshowIntervalSec,
    returnDate: row.returnDate ?? null,
    erasmusCity: row.erasmusCity,
    erasmusLat: row.erasmusLat ?? null,
    erasmusLon: row.erasmusLon ?? null,
    homeCity: row.homeCity ?? null,
    homeLat: row.homeLat ?? null,
    homeLon: row.homeLon ?? null,
    nightStart: row.nightStart,
    nightEnd: row.nightEnd,
    welcomeLetter: row.welcomeLetter,
    welcomeOpenedAt: toIso(row.welcomeOpenedAt),
    lastSeenFrameAt: toIso(row.lastSeenFrameAt),
    lastPushSentAt: toIso(row.lastPushSentAt),
    syncVersion: row.syncVersion,
    updatedAt: toIso(row.updatedAt) ?? new Date().toISOString(),
  };
}

export function createDbRepository(db: CerquicaDb): CerquicaRepository {
  async function ensureSettings(): Promise<FrameSettingsRecord> {
    const rows = await db.select().from(frameSettings).where(eq(frameSettings.id, 1)).limit(1);
    if (rows[0]) return mapSettingsRow(rows[0]);
    const inserted = await db
      .insert(frameSettings)
      .values({ id: 1 })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return mapSettingsRow(inserted[0]);
    const retry = await db.select().from(frameSettings).where(eq(frameSettings.id, 1)).limit(1);
    return mapSettingsRow(retry[0]);
  }

  async function bumpSyncVersion(): Promise<number> {
    await ensureSettings();
    const updated = await db
      .update(frameSettings)
      .set({
        syncVersion: sql`${frameSettings.syncVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(frameSettings.id, 1))
      .returning({ syncVersion: frameSettings.syncVersion });
    return updated[0].syncVersion;
  }

  return {
    getSettings: ensureSettings,

    async updateSettings(patch, options) {
      await ensureSettings();
      const bumpSync = options?.bumpSync ?? true;
      const updateValues: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.senderName !== undefined) updateValues.senderName = patch.senderName;
      if (patch.recipientLabel !== undefined) updateValues.recipientLabel = patch.recipientLabel;
      if (patch.familyMembers !== undefined) updateValues.familyMembers = patch.familyMembers;
      if (patch.setupCompleted !== undefined) updateValues.setupCompleted = patch.setupCompleted;
      if (patch.albumMode !== undefined) updateValues.albumMode = patch.albumMode;
      if (patch.pinnedMemoryId !== undefined) updateValues.pinnedMemoryId = patch.pinnedMemoryId;
      if (patch.slideshowIntervalSec !== undefined) updateValues.slideshowIntervalSec = patch.slideshowIntervalSec;
      if (patch.returnDate !== undefined) updateValues.returnDate = patch.returnDate;
      if (patch.erasmusCity !== undefined) updateValues.erasmusCity = patch.erasmusCity;
      if (patch.erasmusLat !== undefined) updateValues.erasmusLat = patch.erasmusLat;
      if (patch.erasmusLon !== undefined) updateValues.erasmusLon = patch.erasmusLon;
      if (patch.homeCity !== undefined) updateValues.homeCity = patch.homeCity;
      if (patch.homeLat !== undefined) updateValues.homeLat = patch.homeLat;
      if (patch.homeLon !== undefined) updateValues.homeLon = patch.homeLon;
      if (patch.nightStart !== undefined) updateValues.nightStart = patch.nightStart;
      if (patch.nightEnd !== undefined) updateValues.nightEnd = patch.nightEnd;
      if (patch.welcomeLetter !== undefined) updateValues.welcomeLetter = patch.welcomeLetter;
      if (patch.welcomeOpenedAt !== undefined) {
        updateValues.welcomeOpenedAt = patch.welcomeOpenedAt ? new Date(patch.welcomeOpenedAt) : null;
      }
      if (bumpSync) {
        updateValues.syncVersion = sql`${frameSettings.syncVersion} + 1`;
      }
      const rows = await db
        .update(frameSettings)
        .set(updateValues)
        .where(eq(frameSettings.id, 1))
        .returning();
      return mapSettingsRow(rows[0]);
    },

    async listMemories() {
      const rows = await db.select().from(memories).orderBy(desc(memories.createdAt));
      return rows.map(mapMemoryRow);
    },

    async getMemoryById(id) {
      const rows = await db.select().from(memories).where(eq(memories.id, id)).limit(1);
      return rows[0] ? mapMemoryRow(rows[0]) : null;
    },

    async createMemory(input) {
      const rows = await db
        .insert(memories)
        .values({
          type: input.type,
          caption: input.caption ?? null,
          location: input.location ?? null,
          locationLat: input.locationLat ?? null,
          locationLon: input.locationLon ?? null,
          mediaKey: input.mediaKey ?? null,
          thumbKey: input.thumbKey ?? null,
          mimeType: input.mimeType ?? null,
          width: input.width ?? null,
          height: input.height ?? null,
          durationSec: input.durationSec ?? null,
          forMorning: input.forMorning ?? false,
          ...(input.createdAt ? { createdAt: new Date(input.createdAt) } : {}),
        })
        .returning();
      const syncVersion = await bumpSyncVersion();
      return { memory: mapMemoryRow(rows[0]), syncVersion };
    },

    async updateMemory(id, patch) {
      const updateValues: Record<string, unknown> = {};
      if (patch.caption !== undefined) updateValues.caption = patch.caption;
      if (patch.location !== undefined) updateValues.location = patch.location;
      if (patch.locationLat !== undefined) updateValues.locationLat = patch.locationLat;
      if (patch.locationLon !== undefined) updateValues.locationLon = patch.locationLon;
      if (patch.createdAt !== undefined) updateValues.createdAt = new Date(patch.createdAt);
      const rows = await db.update(memories).set(updateValues).where(eq(memories.id, id)).returning();
      if (!rows[0]) return { memory: null };
      const syncVersion = await bumpSyncVersion();
      return { memory: mapMemoryRow(rows[0]), syncVersion };
    },

    async deleteMemory(id) {
      const settings = await ensureSettings();
      const deletedRows = await db.delete(memories).where(eq(memories.id, id)).returning();
      if (!deletedRows[0]) return { deleted: null };
      if (settings.pinnedMemoryId === id) {
        await db
          .update(frameSettings)
          .set({ albumMode: "slideshow", pinnedMemoryId: null, updatedAt: new Date() })
          .where(eq(frameSettings.id, 1));
      }
      const syncVersion = await bumpSyncVersion();
      return { deleted: mapMemoryRow(deletedRows[0]), syncVersion };
    },

    async markMemorySeen(id) {
      const rows = await db
        .update(memories)
        .set({ seenAt: sql`COALESCE(${memories.seenAt}, NOW())` })
        .where(eq(memories.id, id))
        .returning();
      return rows[0] ? mapMemoryRow(rows[0]) : null;
    },

    async markWelcomeOpened() {
      await ensureSettings();
      const rows = await db
        .update(frameSettings)
        .set({ welcomeOpenedAt: sql`COALESCE(${frameSettings.welcomeOpenedAt}, NOW())`, updatedAt: new Date() })
        .where(eq(frameSettings.id, 1))
        .returning();
      return mapSettingsRow(rows[0]);
    },

    async touchFrameLastSeen() {
      await ensureSettings();
      await db.update(frameSettings).set({ lastSeenFrameAt: new Date() }).where(eq(frameSettings.id, 1));
    },

    async createReaction(input) {
      const rows = await db
        .insert(reactions)
        .values({
          kind: input.kind,
          memoryId: input.memoryId ?? null,
          fromMember: input.fromMember ?? null,
        })
        .returning();
      const r = rows[0];
      return {
        id: r.id,
        memoryId: r.memoryId ?? null,
        kind: r.kind,
        fromMember: r.fromMember ?? null,
        createdAt: toIso(r.createdAt) ?? new Date().toISOString(),
      };
    },

    async listRecentReactions(limit = 20) {
      const rows = await db.select().from(reactions).orderBy(desc(reactions.createdAt)).limit(limit);
      return rows.map((r) => ({
        id: r.id,
        memoryId: r.memoryId ?? null,
        kind: r.kind,
        fromMember: r.fromMember ?? null,
        createdAt: toIso(r.createdAt) ?? new Date().toISOString(),
      }));
    },

    async tryClaimPushSlot(cooldownSeconds, now = new Date()) {
      await ensureSettings();
      const cutoff = new Date(now.getTime() - cooldownSeconds * 1000);
      const rows = await db
        .update(frameSettings)
        .set({ lastPushSentAt: now })
        .where(
          sql`${frameSettings.id} = 1 AND (${frameSettings.lastPushSentAt} IS NULL OR ${frameSettings.lastPushSentAt} <= ${cutoff})`
        )
        .returning({ id: frameSettings.id });
      return rows.length > 0;
    },

    async upsertPushSubscription(sub) {
      await db
        .insert(pushSubscriptions)
        .values({
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          userAgent: sub.userAgent ?? null,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: { p256dh: sub.p256dh, auth: sub.auth, userAgent: sub.userAgent ?? null },
        });
    },

    async deletePushSubscription(endpoint) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    },

    async listPushSubscriptions() {
      const rows = await db.select().from(pushSubscriptions);
      return rows.map((r) => ({
        id: r.id,
        endpoint: r.endpoint,
        p256dh: r.p256dh,
        auth: r.auth,
        userAgent: r.userAgent ?? null,
        createdAt: toIso(r.createdAt) ?? new Date().toISOString(),
      }));
    },
  };
}

export function createInMemoryRepository(): CerquicaRepository {
  let settings: FrameSettingsRecord = {
    id: 1,
    senderName: "Tu persona",
    recipientLabel: "casa",
    familyMembers: [],
    setupCompleted: false,
    albumMode: "slideshow",
    pinnedMemoryId: null,
    slideshowIntervalSec: 25,
    returnDate: null,
    erasmusCity: "Erasmus",
    erasmusLat: null,
    erasmusLon: null,
    homeCity: null,
    homeLat: null,
    homeLon: null,
    nightStart: "23:00",
    nightEnd: "08:00",
    welcomeLetter: DEFAULT_WELCOME_LETTER,
    welcomeOpenedAt: null,
    lastSeenFrameAt: null,
    lastPushSentAt: null,
    syncVersion: 1,
    updatedAt: new Date().toISOString(),
  };

  const memoryList: MemoryRecord[] = [];
  const reactionList: ReactionRecord[] = [];
  const subMap = new Map<string, PushSubscriptionRecord>();

  return {
    async getSettings() {
      return { ...settings, familyMembers: [...settings.familyMembers] };
    },

    async updateSettings(patch, options) {
      const bumpSync = options?.bumpSync ?? true;
      settings = {
        ...settings,
        ...patch,
        familyMembers: patch.familyMembers ? [...patch.familyMembers] : [...settings.familyMembers],
        syncVersion: bumpSync ? settings.syncVersion + 1 : settings.syncVersion,
        updatedAt: new Date().toISOString(),
      };
      return { ...settings, familyMembers: [...settings.familyMembers] };
    },

    async listMemories() {
      return [...memoryList].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    },

    async getMemoryById(id) {
      const found = memoryList.find((m) => m.id === id);
      return found ? { ...found } : null;
    },

    async createMemory(input) {
      const memory: MemoryRecord = {
        id: crypto.randomUUID(),
        type: input.type,
        caption: input.caption ?? null,
        location: input.location ?? null,
        locationLat: input.locationLat ?? null,
        locationLon: input.locationLon ?? null,
        mediaKey: input.mediaKey ?? null,
        thumbKey: input.thumbKey ?? null,
        mimeType: input.mimeType ?? null,
        width: input.width ?? null,
        height: input.height ?? null,
        durationSec: input.durationSec ?? null,
        forMorning: input.forMorning ?? false,
        seenAt: null,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      memoryList.push(memory);
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { memory: { ...memory }, syncVersion: settings.syncVersion };
    },

    async updateMemory(id, patch) {
      const idx = memoryList.findIndex((m) => m.id === id);
      if (idx === -1) return { memory: null };
      memoryList[idx] = { ...memoryList[idx], ...patch };
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { memory: { ...memoryList[idx] }, syncVersion: settings.syncVersion };
    },

    async deleteMemory(id) {
      const idx = memoryList.findIndex((m) => m.id === id);
      if (idx === -1) return { deleted: null };
      const [deleted] = memoryList.splice(idx, 1);
      if (settings.pinnedMemoryId === id) {
        settings.pinnedMemoryId = null;
        settings.albumMode = "slideshow";
      }
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { deleted, syncVersion: settings.syncVersion };
    },

    async markMemorySeen(id) {
      const item = memoryList.find((m) => m.id === id);
      if (!item) return null;
      if (!item.seenAt) item.seenAt = new Date().toISOString();
      return { ...item };
    },

    async markWelcomeOpened() {
      if (!settings.welcomeOpenedAt) {
        settings.welcomeOpenedAt = new Date().toISOString();
        settings.updatedAt = settings.welcomeOpenedAt;
      }
      return { ...settings, familyMembers: [...settings.familyMembers] };
    },

    async touchFrameLastSeen() {
      settings.lastSeenFrameAt = new Date().toISOString();
    },

    async createReaction(input) {
      const reaction: ReactionRecord = {
        id: crypto.randomUUID(),
        memoryId: input.memoryId ?? null,
        kind: input.kind,
        fromMember: input.fromMember ?? null,
        createdAt: new Date().toISOString(),
      };
      reactionList.unshift(reaction);
      return { ...reaction };
    },

    async listRecentReactions(limit = 20) {
      return reactionList.slice(0, limit).map((r) => ({ ...r }));
    },

    async tryClaimPushSlot(cooldownSeconds, now = new Date()) {
      const lastMs = settings.lastPushSentAt ? Date.parse(settings.lastPushSentAt) : 0;
      if (lastMs && now.getTime() - lastMs < cooldownSeconds * 1000) return false;
      settings.lastPushSentAt = now.toISOString();
      return true;
    },

    async upsertPushSubscription(sub) {
      const existing = subMap.get(sub.endpoint);
      subMap.set(sub.endpoint, {
        id: existing?.id ?? crypto.randomUUID(),
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        userAgent: sub.userAgent ?? null,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      });
    },

    async deletePushSubscription(endpoint) {
      subMap.delete(endpoint);
    },

    async listPushSubscriptions() {
      return Array.from(subMap.values()).map((s) => ({ ...s }));
    },
  };
}
