import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { CerquicaDb } from "./index";
import {
  DEFAULT_FRAME_ID,
  frames,
  frameSettings,
  homeMembers,
  memories,
  pushSubscriptions,
  reactions,
  users,
} from "./schema";

export type HomeRole = "owner" | "member";

export interface UserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  isInstanceAdmin: boolean;
  createdAt: string;
}

export interface HomeMemberRecord {
  id: string;
  frameId: string;
  userId: string;
  role: HomeRole;
  createdAt: string;
}

export interface HomeMemberWithUser extends HomeMemberRecord {
  username: string;
  displayName: string;
}

export interface FrameRecord {
  id: string;
  name: string;
  pairCode: string;
  inviteCode?: string | null;
  r2ConfigEnc?: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface MemoryRecord {
  id: string;
  frameId?: string;
  authorUserId?: string | null;
  authorName?: string | null;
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
  sizeBytes?: number | null;
  forMorning: boolean;
  seenAt: string | null;
  createdAt: string;
}

export interface NewMemoryInput {
  frameId?: string;
  authorUserId?: string | null;
  authorName?: string | null;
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
  sizeBytes?: number | null;
  forMorning?: boolean;
  createdAt?: string;
}

export interface ReactionRecord {
  id: string;
  frameId?: string;
  memoryId: string | null;
  kind: "miss_you" | "heart";
  fromMember: string | null;
  createdAt: string;
}

export interface FrameSettingsRecord {
  frameId: string;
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
  reloadNonce: number;
  syncVersion: number;
  updatedAt: string;
}

export type UpdateSettingsInput = Partial<
  Omit<FrameSettingsRecord, "frameId" | "reloadNonce" | "syncVersion" | "updatedAt" | "lastSeenFrameAt" | "lastPushSentAt">
>;

export interface PushSubscriptionRecord {
  id: string;
  userId?: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string | null;
  createdAt: string;
}

export interface CerquicaRepository {
  // Users & Memberships
  countUsers(): Promise<number>;
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByUsername(username: string): Promise<UserRecord | null>;
  getInstanceAdmin(): Promise<UserRecord | null>;
  createUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    isInstanceAdmin?: boolean;
  }): Promise<UserRecord>;
  claimExistingDataForAdmin(adminUserId: string): Promise<void>;

  listFramesForUser(userId: string): Promise<Array<FrameRecord & { role: HomeRole }>>;
  getMembership(frameId: string, userId: string): Promise<HomeMemberRecord | null>;
  listFrameMembers(frameId: string): Promise<HomeMemberWithUser[]>;
  addHomeMember(frameId: string, userId: string, role?: HomeRole): Promise<HomeMemberRecord>;
  removeHomeMember(frameId: string, userId: string): Promise<boolean>;
  findFrameByInviteCode(inviteCode: string): Promise<FrameRecord | null>;
  regenerateInviteCode(frameId: string): Promise<string | null>;
  updateFrameR2Config(frameId: string, r2ConfigEnc: string | null): Promise<FrameRecord | null>;
  findFrameForMediaKey(key: string): Promise<FrameRecord | null>;
  findFramesForMediaKey(key: string): Promise<FrameRecord[]>;

  // Frames
  listFrames(): Promise<FrameRecord[]>;
  getDefaultFrame(): Promise<FrameRecord>;
  getFrameById(frameId: string): Promise<FrameRecord | null>;
  findFrameByPairCode(pairCode: string): Promise<FrameRecord | null>;
  createFrame(input: {
    name: string;
    recipientLabel?: string;
    pairCode?: string;
    inviteCode?: string;
    r2ConfigEnc?: string | null;
    ownerUserId?: string;
    ownerDisplayName?: string;
    copyFromFrameId?: string;
  }): Promise<{ frame: FrameRecord; settings: FrameSettingsRecord }>;
  renameFrame(frameId: string, name: string): Promise<FrameRecord | null>;
  deleteFrame(frameId: string): Promise<{ deleted: boolean; orphanMediaKeys: string[] }>;

  // Settings
  getSettings(frameId?: string): Promise<FrameSettingsRecord>;
  updateSettings(
    patch: UpdateSettingsInput,
    options?: { bumpSync?: boolean; frameId?: string }
  ): Promise<FrameSettingsRecord>;
  triggerRemoteReload(frameId?: string): Promise<{ syncVersion: number; reloadNonce: number }>;

  // Memories
  listMemories(frameId?: string): Promise<MemoryRecord[]>;
  listAllMemories(): Promise<MemoryRecord[]>;
  getMemoryById(id: string): Promise<MemoryRecord | null>;
  createMemory(input: NewMemoryInput): Promise<{ memory: MemoryRecord; syncVersion: number }>;
  createMemoriesForFrames(
    frameIds: string[],
    input: Omit<NewMemoryInput, "frameId">
  ): Promise<{ memories: MemoryRecord[]; syncVersions: Array<{ frameId: string; syncVersion: number }> }>;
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
  countMediaKeyReferences(key: string): Promise<number>;
  frameOwnsMediaKey(frameId: string, key: string): Promise<boolean>;

  // Frame interactions & push
  markMemorySeen(id: string): Promise<MemoryRecord | null>;
  markWelcomeOpened(frameId?: string): Promise<FrameSettingsRecord>;
  touchFrameLastSeen(frameId?: string): Promise<void>;
  createReaction(input: {
    frameId?: string;
    kind: "miss_you" | "heart";
    memoryId?: string | null;
    fromMember?: string | null;
  }): Promise<ReactionRecord>;
  listRecentReactions(limit?: number, frameId?: string): Promise<ReactionRecord[]>;
  tryClaimPushSlot(cooldownSeconds: number, now?: Date, frameId?: string): Promise<boolean>;
  resetPushSlot(expectedTimestamp: Date, frameId?: string): Promise<void>;
  upsertPushSubscription(sub: {
    userId?: string | null;
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string | null;
  }): Promise<void>;
  pruneDevicePushSubscriptions(userId: string, keepEndpoint: string, userAgent: string): Promise<number>;
  deletePushSubscription(endpoint: string, userId?: string | null): Promise<void>;
  listPushSubscriptions(userId?: string | null): Promise<PushSubscriptionRecord[]>;
  listPushSubscriptionsForFrame(frameId: string): Promise<PushSubscriptionRecord[]>;
}

const DEFAULT_WELCOME_LETTER =
  "A partir de hoy, esta es vuestra ventana a mi viaje. Cada vez que miréis el marco, estaré un poco más cerquica.";

function generateCode(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${hex}`;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function mapUserRow(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    isInstanceAdmin: row.isInstanceAdmin,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapMemberRow(row: typeof homeMembers.$inferSelect): HomeMemberRecord {
  return {
    id: row.id,
    frameId: row.frameId,
    userId: row.userId,
    role: row.role,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapFrameRow(row: typeof frames.$inferSelect): FrameRecord {
  return {
    id: row.id,
    name: row.name,
    pairCode: row.pairCode,
    inviteCode: row.inviteCode ?? null,
    r2ConfigEnc: row.r2ConfigEnc ?? null,
    isDefault: row.isDefault,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapMemoryRow(row: typeof memories.$inferSelect): MemoryRecord {
  return {
    id: row.id,
    frameId: row.frameId,
    authorUserId: row.authorUserId ?? null,
    authorName: row.authorName ?? null,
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
    sizeBytes: row.sizeBytes ?? null,
    forMorning: row.forMorning,
    seenAt: toIso(row.seenAt),
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapSettingsRow(row: typeof frameSettings.$inferSelect): FrameSettingsRecord {
  return {
    frameId: row.frameId,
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
    reloadNonce: row.reloadNonce,
    syncVersion: row.syncVersion,
    updatedAt: toIso(row.updatedAt) ?? new Date().toISOString(),
  };
}

function mapSubRow(row: typeof pushSubscriptions.$inferSelect): PushSubscriptionRecord {
  return {
    id: row.id,
    userId: row.userId ?? null,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    userAgent: row.userAgent ?? null,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

export function createDbRepository(db: CerquicaDb): CerquicaRepository {
  async function ensureDefaultFrame(): Promise<FrameRecord> {
    const existing = await db.select().from(frames).where(eq(frames.id, DEFAULT_FRAME_ID)).limit(1);
    if (existing[0]) return mapFrameRow(existing[0]);

    const byDefault = await db.select().from(frames).where(eq(frames.isDefault, true)).limit(1);
    if (byDefault[0]) return mapFrameRow(byDefault[0]);

    const inserted = await db
      .insert(frames)
      .values({
        id: DEFAULT_FRAME_ID,
        name: "Casa",
        pairCode: "default",
        inviteCode: generateCode("JOIN"),
        isDefault: true,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return mapFrameRow(inserted[0]);

    const retry = await db.select().from(frames).where(eq(frames.id, DEFAULT_FRAME_ID)).limit(1);
    return mapFrameRow(retry[0]);
  }

  async function ensureSettings(frameId: string = DEFAULT_FRAME_ID): Promise<FrameSettingsRecord> {
    if (frameId === DEFAULT_FRAME_ID) {
      await ensureDefaultFrame();
    }
    const rows = await db.select().from(frameSettings).where(eq(frameSettings.frameId, frameId)).limit(1);
    if (rows[0]) return mapSettingsRow(rows[0]);
    const inserted = await db
      .insert(frameSettings)
      .values({ frameId })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return mapSettingsRow(inserted[0]);
    const retry = await db.select().from(frameSettings).where(eq(frameSettings.frameId, frameId)).limit(1);
    return mapSettingsRow(retry[0]);
  }

  async function bumpSyncVersion(frameId: string = DEFAULT_FRAME_ID): Promise<number> {
    await ensureSettings(frameId);
    const updated = await db
      .update(frameSettings)
      .set({
        syncVersion: sql`${frameSettings.syncVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(frameSettings.frameId, frameId))
      .returning({ syncVersion: frameSettings.syncVersion });
    return updated[0].syncVersion;
  }

  async function countMediaKeyRefs(key: string): Promise<number> {
    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(memories)
      .where(or(eq(memories.mediaKey, key), eq(memories.thumbKey, key)));
    return Number(rows[0]?.count ?? 0);
  }

  return {
    async countUsers() {
      const rows = await db.select({ count: sql<number>`count(*)::int` }).from(users);
      return Number(rows[0]?.count ?? 0);
    },

    async getUserById(id) {
      const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return rows[0] ? mapUserRow(rows[0]) : null;
    },

    async getUserByUsername(username) {
      const clean = normalizeUsername(username);
      if (!clean) return null;
      const rows = await db.select().from(users).where(eq(users.username, clean)).limit(1);
      return rows[0] ? mapUserRow(rows[0]) : null;
    },

    async getInstanceAdmin() {
      const rows = await db.select().from(users).where(eq(users.isInstanceAdmin, true)).limit(1);
      return rows[0] ? mapUserRow(rows[0]) : null;
    },

    async createUser(input) {
      const rows = await db
        .insert(users)
        .values({
          username: normalizeUsername(input.username),
          displayName: input.displayName.trim(),
          passwordHash: input.passwordHash,
          isInstanceAdmin: input.isInstanceAdmin ?? false,
        })
        .returning();
      return mapUserRow(rows[0]);
    },

    async claimExistingDataForAdmin(adminUserId) {
      await ensureDefaultFrame();
      const allFrames = await db.select().from(frames);
      for (const f of allFrames) {
        await db
          .insert(homeMembers)
          .values({
            frameId: f.id,
            userId: adminUserId,
            role: "owner",
          })
          .onConflictDoNothing();
      }
      await db
        .update(pushSubscriptions)
        .set({ userId: adminUserId })
        .where(isNull(pushSubscriptions.userId));
    },

    async listFramesForUser(userId) {
      const rows = await db
        .select({
          frame: frames,
          role: homeMembers.role,
        })
        .from(homeMembers)
        .innerJoin(frames, eq(homeMembers.frameId, frames.id))
        .where(eq(homeMembers.userId, userId))
        .orderBy(desc(frames.isDefault), asc(frames.createdAt));

      return rows.map((r) => ({
        ...mapFrameRow(r.frame),
        role: r.role,
      }));
    },

    async getMembership(frameId, userId) {
      const rows = await db
        .select()
        .from(homeMembers)
        .where(and(eq(homeMembers.frameId, frameId), eq(homeMembers.userId, userId)))
        .limit(1);
      return rows[0] ? mapMemberRow(rows[0]) : null;
    },

    async listFrameMembers(frameId) {
      const rows = await db
        .select({
          member: homeMembers,
          username: users.username,
          displayName: users.displayName,
        })
        .from(homeMembers)
        .innerJoin(users, eq(homeMembers.userId, users.id))
        .where(eq(homeMembers.frameId, frameId))
        .orderBy(asc(homeMembers.createdAt));

      return rows.map((r) => ({
        ...mapMemberRow(r.member),
        username: r.username,
        displayName: r.displayName,
      }));
    },

    async addHomeMember(frameId, userId, role = "member") {
      const existing = await this.getMembership(frameId, userId);
      if (existing) return existing;
      const rows = await db
        .insert(homeMembers)
        .values({ frameId, userId, role })
        .onConflictDoNothing()
        .returning();
      if (rows[0]) return mapMemberRow(rows[0]);
      const retry = await this.getMembership(frameId, userId);
      return retry!;
    },

    async removeHomeMember(frameId, userId) {
      const rows = await db
        .delete(homeMembers)
        .where(and(eq(homeMembers.frameId, frameId), eq(homeMembers.userId, userId)))
        .returning({ id: homeMembers.id });
      return rows.length > 0;
    },

    async findFrameByInviteCode(inviteCode) {
      const clean = inviteCode.trim();
      if (!clean) return null;
      const rows = await db.select().from(frames).where(eq(frames.inviteCode, clean)).limit(1);
      return rows[0] ? mapFrameRow(rows[0]) : null;
    },

    async regenerateInviteCode(frameId) {
      const nextCode = generateCode("JOIN");
      const rows = await db
        .update(frames)
        .set({ inviteCode: nextCode })
        .where(eq(frames.id, frameId))
        .returning({ inviteCode: frames.inviteCode });
      return rows[0]?.inviteCode ?? null;
    },

    async updateFrameR2Config(frameId, r2ConfigEnc) {
      const rows = await db
        .update(frames)
        .set({ r2ConfigEnc })
        .where(eq(frames.id, frameId))
        .returning();
      return rows[0] ? mapFrameRow(rows[0]) : null;
    },

    async findFrameForMediaKey(key) {
      const rows = await db
        .select({ frame: frames })
        .from(memories)
        .innerJoin(frames, eq(memories.frameId, frames.id))
        .where(or(eq(memories.mediaKey, key), eq(memories.thumbKey, key)))
        .limit(1);
      return rows[0] ? mapFrameRow(rows[0].frame) : null;
    },

    async findFramesForMediaKey(key) {
      const rows = await db
        .select({ frame: frames })
        .from(memories)
        .innerJoin(frames, eq(memories.frameId, frames.id))
        .where(or(eq(memories.mediaKey, key), eq(memories.thumbKey, key)));
      const unique = new Map<string, FrameRecord>();
      for (const r of rows) {
        if (!unique.has(r.frame.id)) unique.set(r.frame.id, mapFrameRow(r.frame));
      }
      return Array.from(unique.values());
    },

    async listFrames() {
      await ensureDefaultFrame();
      const rows = await db
        .select()
        .from(frames)
        .orderBy(desc(frames.isDefault), asc(frames.createdAt));
      return rows.map(mapFrameRow);
    },

    getDefaultFrame: ensureDefaultFrame,

    async getFrameById(frameId) {
      if (frameId === DEFAULT_FRAME_ID) {
        return ensureDefaultFrame();
      }
      const rows = await db.select().from(frames).where(eq(frames.id, frameId)).limit(1);
      return rows[0] ? mapFrameRow(rows[0]) : null;
    },

    async findFrameByPairCode(pairCode) {
      const clean = pairCode.trim();
      if (!clean) return null;
      const rows = await db.select().from(frames).where(eq(frames.pairCode, clean)).limit(1);
      return rows[0] ? mapFrameRow(rows[0]) : null;
    },

    async createFrame(input) {
      await ensureDefaultFrame();
      const name = input.name.trim() || "Nuevo marco";
      const pairCode = input.pairCode?.trim() || generateCode("CERQ");
      const inviteCode = input.inviteCode?.trim() || generateCode("JOIN");
      const created = await db
        .insert(frames)
        .values({
          name,
          pairCode,
          inviteCode,
          r2ConfigEnc: input.r2ConfigEnc ?? null,
          isDefault: false,
        })
        .returning();
      const frame = mapFrameRow(created[0]);

      if (input.ownerUserId) {
        await db
          .insert(homeMembers)
          .values({
            frameId: frame.id,
            userId: input.ownerUserId,
            role: "owner",
          })
          .onConflictDoNothing();
      }

      const sourceSettings = input.copyFromFrameId
        ? await ensureSettings(input.copyFromFrameId)
        : !input.r2ConfigEnc
          ? await ensureSettings(DEFAULT_FRAME_ID)
          : null;

      const settingsRows = await db
        .insert(frameSettings)
        .values({
          frameId: frame.id,
          senderName: input.ownerDisplayName?.trim() || sourceSettings?.senderName || "Tu persona",
          recipientLabel: input.recipientLabel?.trim() || name,
          familyMembers: [],
          setupCompleted: true,
          albumMode: "slideshow",
          pinnedMemoryId: null,
          slideshowIntervalSec: sourceSettings?.slideshowIntervalSec ?? 25,
          returnDate: sourceSettings?.returnDate ?? null,
          erasmusCity: sourceSettings?.erasmusCity ?? "Erasmus",
          erasmusLat: sourceSettings?.erasmusLat ?? null,
          erasmusLon: sourceSettings?.erasmusLon ?? null,
          homeCity: sourceSettings?.homeCity ?? null,
          homeLat: sourceSettings?.homeLat ?? null,
          homeLon: sourceSettings?.homeLon ?? null,
          nightStart: sourceSettings?.nightStart ?? "23:00",
          nightEnd: sourceSettings?.nightEnd ?? "08:00",
          welcomeLetter: DEFAULT_WELCOME_LETTER,
          welcomeOpenedAt: null,
          reloadNonce: 0,
          syncVersion: 1,
        })
        .returning();

      return { frame, settings: mapSettingsRow(settingsRows[0]) };
    },

    async renameFrame(frameId, name) {
      const clean = name.trim();
      if (!clean) return null;
      const rows = await db
        .update(frames)
        .set({ name: clean })
        .where(eq(frames.id, frameId))
        .returning();
      return rows[0] ? mapFrameRow(rows[0]) : null;
    },

    async deleteFrame(frameId) {
      const allFrames = await this.listFrames();
      const target = allFrames.find((f) => f.id === frameId);
      if (!target || target.isDefault || allFrames.length <= 1) {
        return { deleted: false, orphanMediaKeys: [] };
      }

      const frameMemories = await db
        .select({ mediaKey: memories.mediaKey, thumbKey: memories.thumbKey })
        .from(memories)
        .where(eq(memories.frameId, frameId));
      const candidateKeys = new Set<string>();
      for (const m of frameMemories) {
        if (m.mediaKey) candidateKeys.add(m.mediaKey);
        if (m.thumbKey) candidateKeys.add(m.thumbKey);
      }

      await db.delete(frames).where(eq(frames.id, frameId));

      const orphanMediaKeys: string[] = [];
      for (const key of candidateKeys) {
        if ((await countMediaKeyRefs(key)) === 0) {
          orphanMediaKeys.push(key);
        }
      }
      return { deleted: true, orphanMediaKeys };
    },

    getSettings: ensureSettings,

    async updateSettings(patch, options) {
      const frameId = options?.frameId ?? DEFAULT_FRAME_ID;
      await ensureSettings(frameId);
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
        .where(eq(frameSettings.frameId, frameId))
        .returning();
      return mapSettingsRow(rows[0]);
    },

    async triggerRemoteReload(frameId = DEFAULT_FRAME_ID) {
      await ensureSettings(frameId);
      const rows = await db
        .update(frameSettings)
        .set({
          reloadNonce: sql`${frameSettings.reloadNonce} + 1`,
          syncVersion: sql`${frameSettings.syncVersion} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(frameSettings.frameId, frameId))
        .returning({
          syncVersion: frameSettings.syncVersion,
          reloadNonce: frameSettings.reloadNonce,
        });
      return rows[0];
    },

    async listMemories(frameId = DEFAULT_FRAME_ID) {
      const rows = await db
        .select()
        .from(memories)
        .where(eq(memories.frameId, frameId))
        .orderBy(desc(memories.createdAt));
      return rows.map(mapMemoryRow);
    },

    async listAllMemories() {
      const rows = await db.select().from(memories).orderBy(desc(memories.createdAt));
      return rows.map(mapMemoryRow);
    },

    async getMemoryById(id) {
      const rows = await db.select().from(memories).where(eq(memories.id, id)).limit(1);
      return rows[0] ? mapMemoryRow(rows[0]) : null;
    },

    async createMemory(input) {
      const frameId = input.frameId ?? DEFAULT_FRAME_ID;
      await ensureSettings(frameId);
      const rows = await db
        .insert(memories)
        .values({
          frameId,
          authorUserId: input.authorUserId ?? null,
          authorName: input.authorName ?? null,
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
          sizeBytes: input.sizeBytes ?? null,
          forMorning: input.forMorning ?? false,
          ...(input.createdAt ? { createdAt: new Date(input.createdAt) } : {}),
        })
        .returning();
      const syncVersion = await bumpSyncVersion(frameId);
      return { memory: mapMemoryRow(rows[0]), syncVersion };
    },

    async createMemoriesForFrames(frameIds, input) {
      const uniqueIds = Array.from(new Set(frameIds.length > 0 ? frameIds : [DEFAULT_FRAME_ID]));
      const createdMemories: MemoryRecord[] = [];
      const syncVersions: Array<{ frameId: string; syncVersion: number }> = [];
      for (const frameId of uniqueIds) {
        const res = await this.createMemory({ ...input, frameId });
        createdMemories.push(res.memory);
        syncVersions.push({ frameId, syncVersion: res.syncVersion });
      }
      return { memories: createdMemories, syncVersions };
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
      const syncVersion = await bumpSyncVersion(rows[0].frameId);
      return { memory: mapMemoryRow(rows[0]), syncVersion };
    },

    async deleteMemory(id) {
      const deletedRows = await db.delete(memories).where(eq(memories.id, id)).returning();
      if (!deletedRows[0]) return { deleted: null };
      const deleted = mapMemoryRow(deletedRows[0]);
      const frameId = deleted.frameId ?? DEFAULT_FRAME_ID;
      const settings = await ensureSettings(frameId);
      if (settings.pinnedMemoryId === id) {
        await db
          .update(frameSettings)
          .set({ albumMode: "slideshow", pinnedMemoryId: null, updatedAt: new Date() })
          .where(eq(frameSettings.frameId, frameId));
      }
      const syncVersion = await bumpSyncVersion(frameId);
      return { deleted, syncVersion };
    },

    countMediaKeyReferences: countMediaKeyRefs,

    async frameOwnsMediaKey(frameId, key) {
      const rows = await db
        .select({ id: memories.id })
        .from(memories)
        .where(and(eq(memories.frameId, frameId), or(eq(memories.mediaKey, key), eq(memories.thumbKey, key))))
        .limit(1);
      return rows.length > 0;
    },

    async markMemorySeen(id) {
      const rows = await db
        .update(memories)
        .set({ seenAt: sql`COALESCE(${memories.seenAt}, NOW())` })
        .where(eq(memories.id, id))
        .returning();
      return rows[0] ? mapMemoryRow(rows[0]) : null;
    },

    async markWelcomeOpened(frameId = DEFAULT_FRAME_ID) {
      await ensureSettings(frameId);
      const rows = await db
        .update(frameSettings)
        .set({ welcomeOpenedAt: sql`COALESCE(${frameSettings.welcomeOpenedAt}, NOW())`, updatedAt: new Date() })
        .where(eq(frameSettings.frameId, frameId))
        .returning();
      return mapSettingsRow(rows[0]);
    },

    async touchFrameLastSeen(frameId = DEFAULT_FRAME_ID) {
      await ensureSettings(frameId);
      await db.update(frameSettings).set({ lastSeenFrameAt: new Date() }).where(eq(frameSettings.frameId, frameId));
    },

    async createReaction(input) {
      const frameId = input.frameId ?? DEFAULT_FRAME_ID;
      const rows = await db
        .insert(reactions)
        .values({
          frameId,
          kind: input.kind,
          memoryId: input.memoryId ?? null,
          fromMember: input.fromMember ?? null,
        })
        .returning();
      const r = rows[0];
      return {
        id: r.id,
        frameId: r.frameId,
        memoryId: r.memoryId ?? null,
        kind: r.kind,
        fromMember: r.fromMember ?? null,
        createdAt: toIso(r.createdAt) ?? new Date().toISOString(),
      };
    },

    async listRecentReactions(limit = 20, frameId = DEFAULT_FRAME_ID) {
      const rows = await db
        .select()
        .from(reactions)
        .where(eq(reactions.frameId, frameId))
        .orderBy(desc(reactions.createdAt))
        .limit(limit);
      return rows.map((r) => ({
        id: r.id,
        frameId: r.frameId,
        memoryId: r.memoryId ?? null,
        kind: r.kind,
        fromMember: r.fromMember ?? null,
        createdAt: toIso(r.createdAt) ?? new Date().toISOString(),
      }));
    },

    async tryClaimPushSlot(cooldownSeconds, now = new Date(), frameId = DEFAULT_FRAME_ID) {
      await ensureSettings(frameId);
      const cutoff = new Date(now.getTime() - cooldownSeconds * 1000);
      const rows = await db
        .update(frameSettings)
        .set({ lastPushSentAt: now })
        .where(
          sql`${frameSettings.frameId} = ${frameId} AND (${frameSettings.lastPushSentAt} IS NULL OR ${frameSettings.lastPushSentAt} <= ${cutoff})`
        )
        .returning({ frameId: frameSettings.frameId });
      return rows.length > 0;
    },

    async resetPushSlot(expectedTimestamp, frameId = DEFAULT_FRAME_ID) {
      await db
        .update(frameSettings)
        .set({ lastPushSentAt: null })
        .where(and(eq(frameSettings.frameId, frameId), eq(frameSettings.lastPushSentAt, expectedTimestamp)));
    },

    async upsertPushSubscription(sub) {
      await db
        .insert(pushSubscriptions)
        .values({
          userId: sub.userId ?? null,
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          userAgent: sub.userAgent ?? null,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            userId: sub.userId ?? null,
            p256dh: sub.p256dh,
            auth: sub.auth,
            userAgent: sub.userAgent ?? null,
          },
        });
    },

    async pruneDevicePushSubscriptions(userId, keepEndpoint, userAgent) {
      const cleanUa = userAgent.trim();
      if (!userId || !cleanUa) return 0;
      const rows = await db
        .delete(pushSubscriptions)
        .where(
          sql`${pushSubscriptions.userId} = ${userId} AND ${pushSubscriptions.userAgent} = ${cleanUa} AND ${pushSubscriptions.endpoint} <> ${keepEndpoint}`
        )
        .returning({ id: pushSubscriptions.id });
      return rows.length;
    },

    async deletePushSubscription(endpoint, userId) {
      if (userId) {
        await db
          .delete(pushSubscriptions)
          .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)));
        return;
      }
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
    },

    async listPushSubscriptions(userId) {
      if (userId) {
        const rows = await db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.userId, userId));
        return rows.map(mapSubRow);
      }
      const rows = await db.select().from(pushSubscriptions);
      return rows.map(mapSubRow);
    },

    async listPushSubscriptionsForFrame(frameId) {
      const members = await db
        .select({ userId: homeMembers.userId })
        .from(homeMembers)
        .where(eq(homeMembers.frameId, frameId));
      const userIds = members.map((m) => m.userId);

      if (userIds.length === 0) {
        if (frameId === DEFAULT_FRAME_ID) {
          const rows = await db.select().from(pushSubscriptions);
          return rows.map(mapSubRow);
        }
        return [];
      }

      const condition =
        frameId === DEFAULT_FRAME_ID
          ? or(inArray(pushSubscriptions.userId, userIds), isNull(pushSubscriptions.userId))
          : inArray(pushSubscriptions.userId, userIds);
      const rows = await db.select().from(pushSubscriptions).where(condition);
      return rows.map(mapSubRow);
    },
  };
}

function makeDefaultSettings(frameId: string, overrides: Partial<FrameSettingsRecord> = {}): FrameSettingsRecord {
  return {
    frameId,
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
    reloadNonce: 0,
    syncVersion: 1,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createInMemoryRepository(): CerquicaRepository {
  const userList: UserRecord[] = [];
  const memberList: HomeMemberRecord[] = [];
  const frameList: FrameRecord[] = [
    {
      id: DEFAULT_FRAME_ID,
      name: "Casa",
      pairCode: "default",
      inviteCode: generateCode("JOIN"),
      r2ConfigEnc: null,
      isDefault: true,
      createdAt: new Date().toISOString(),
    },
  ];
  const settingsMap = new Map<string, FrameSettingsRecord>([
    [DEFAULT_FRAME_ID, makeDefaultSettings(DEFAULT_FRAME_ID)],
  ]);
  const memoryList: MemoryRecord[] = [];
  const reactionList: ReactionRecord[] = [];
  const subMap = new Map<string, PushSubscriptionRecord>();

  function getOrCreateSettings(frameId: string): FrameSettingsRecord {
    const existing = settingsMap.get(frameId);
    if (existing) return existing;
    const created = makeDefaultSettings(frameId);
    settingsMap.set(frameId, created);
    return created;
  }

  return {
    async countUsers() {
      return userList.length;
    },

    async getUserById(id) {
      const found = userList.find((u) => u.id === id);
      return found ? { ...found } : null;
    },

    async getUserByUsername(username) {
      const clean = normalizeUsername(username);
      const found = userList.find((u) => u.username === clean);
      return found ? { ...found } : null;
    },

    async getInstanceAdmin() {
      const found = userList.find((u) => u.isInstanceAdmin);
      return found ? { ...found } : null;
    },

    async createUser(input) {
      const clean = normalizeUsername(input.username);
      if (userList.some((u) => u.username === clean)) {
        throw new Error("El nombre de usuario ya existe");
      }
      const user: UserRecord = {
        id: crypto.randomUUID(),
        username: clean,
        displayName: input.displayName.trim(),
        passwordHash: input.passwordHash,
        isInstanceAdmin: input.isInstanceAdmin ?? false,
        createdAt: new Date().toISOString(),
      };
      userList.push(user);
      return { ...user };
    },

    async claimExistingDataForAdmin(adminUserId) {
      for (const f of frameList) {
        if (!memberList.some((m) => m.frameId === f.id && m.userId === adminUserId)) {
          memberList.push({
            id: crypto.randomUUID(),
            frameId: f.id,
            userId: adminUserId,
            role: "owner",
            createdAt: new Date().toISOString(),
          });
        }
      }
      for (const sub of subMap.values()) {
        if (!sub.userId) sub.userId = adminUserId;
      }
    },

    async listFramesForUser(userId) {
      const userMemberships = memberList.filter((m) => m.userId === userId);
      const roleByFrame = new Map(userMemberships.map((m) => [m.frameId, m.role]));
      return frameList
        .filter((f) => roleByFrame.has(f.id))
        .map((f) => ({ ...f, role: roleByFrame.get(f.id)! }));
    },

    async getMembership(frameId, userId) {
      const found = memberList.find((m) => m.frameId === frameId && m.userId === userId);
      return found ? { ...found } : null;
    },

    async listFrameMembers(frameId) {
      return memberList
        .filter((m) => m.frameId === frameId)
        .map((m) => {
          const u = userList.find((x) => x.id === m.userId);
          return {
            ...m,
            username: u?.username ?? "usuario",
            displayName: u?.displayName ?? "Usuario",
          };
        });
    },

    async addHomeMember(frameId, userId, role = "member") {
      const existing = memberList.find((m) => m.frameId === frameId && m.userId === userId);
      if (existing) return { ...existing };
      const record: HomeMemberRecord = {
        id: crypto.randomUUID(),
        frameId,
        userId,
        role,
        createdAt: new Date().toISOString(),
      };
      memberList.push(record);
      return { ...record };
    },

    async removeHomeMember(frameId, userId) {
      const idx = memberList.findIndex((m) => m.frameId === frameId && m.userId === userId);
      if (idx === -1) return false;
      memberList.splice(idx, 1);
      return true;
    },

    async findFrameByInviteCode(inviteCode) {
      const clean = inviteCode.trim();
      if (!clean) return null;
      const found = frameList.find((f) => f.inviteCode === clean);
      return found ? { ...found } : null;
    },

    async regenerateInviteCode(frameId) {
      const frame = frameList.find((f) => f.id === frameId);
      if (!frame) return null;
      frame.inviteCode = generateCode("JOIN");
      return frame.inviteCode;
    },

    async updateFrameR2Config(frameId, r2ConfigEnc) {
      const frame = frameList.find((f) => f.id === frameId);
      if (!frame) return null;
      frame.r2ConfigEnc = r2ConfigEnc;
      return { ...frame };
    },

    async findFrameForMediaKey(key) {
      const mem = memoryList.find((m) => m.mediaKey === key || m.thumbKey === key);
      if (!mem) return null;
      const frame = frameList.find((f) => f.id === (mem.frameId ?? DEFAULT_FRAME_ID));
      return frame ? { ...frame } : null;
    },

    async findFramesForMediaKey(key) {
      const ids = new Set(
        memoryList
          .filter((m) => m.mediaKey === key || m.thumbKey === key)
          .map((m) => m.frameId ?? DEFAULT_FRAME_ID)
      );
      return frameList.filter((f) => ids.has(f.id)).map((f) => ({ ...f }));
    },

    async listFrames() {
      return frameList.map((f) => ({ ...f }));
    },

    async getDefaultFrame() {
      const def = frameList.find((f) => f.isDefault) ?? frameList[0];
      return { ...def };
    },

    async getFrameById(frameId) {
      const found = frameList.find((f) => f.id === frameId);
      return found ? { ...found } : null;
    },

    async findFrameByPairCode(pairCode) {
      const clean = pairCode.trim();
      if (!clean) return null;
      const found = frameList.find((f) => f.pairCode === clean);
      return found ? { ...found } : null;
    },

    async createFrame(input) {
      const name = input.name.trim() || "Nuevo marco";
      const frame: FrameRecord = {
        id: crypto.randomUUID(),
        name,
        pairCode: input.pairCode?.trim() || generateCode("CERQ"),
        inviteCode: input.inviteCode?.trim() || generateCode("JOIN"),
        r2ConfigEnc: input.r2ConfigEnc ?? null,
        isDefault: false,
        createdAt: new Date().toISOString(),
      };
      frameList.push(frame);

      if (input.ownerUserId) {
        memberList.push({
          id: crypto.randomUUID(),
          frameId: frame.id,
          userId: input.ownerUserId,
          role: "owner",
          createdAt: new Date().toISOString(),
        });
      }

      const source = input.copyFromFrameId
        ? getOrCreateSettings(input.copyFromFrameId)
        : !input.r2ConfigEnc
          ? getOrCreateSettings(DEFAULT_FRAME_ID)
          : null;

      const settings = makeDefaultSettings(frame.id, {
        senderName: input.ownerDisplayName?.trim() || source?.senderName || "Tu persona",
        recipientLabel: input.recipientLabel?.trim() || name,
        familyMembers: [],
        setupCompleted: true,
        slideshowIntervalSec: source?.slideshowIntervalSec ?? 25,
        returnDate: source?.returnDate ?? null,
        erasmusCity: source?.erasmusCity ?? "Erasmus",
        erasmusLat: source?.erasmusLat ?? null,
        erasmusLon: source?.erasmusLon ?? null,
        homeCity: source?.homeCity ?? null,
        homeLat: source?.homeLat ?? null,
        homeLon: source?.homeLon ?? null,
        nightStart: source?.nightStart ?? "23:00",
        nightEnd: source?.nightEnd ?? "08:00",
      });
      settingsMap.set(frame.id, settings);
      return { frame: { ...frame }, settings: { ...settings, familyMembers: [...settings.familyMembers] } };
    },

    async renameFrame(frameId, name) {
      const clean = name.trim();
      if (!clean) return null;
      const frame = frameList.find((f) => f.id === frameId);
      if (!frame) return null;
      frame.name = clean;
      return { ...frame };
    },

    async deleteFrame(frameId) {
      const idx = frameList.findIndex((f) => f.id === frameId);
      if (idx === -1 || frameList[idx].isDefault || frameList.length <= 1) {
        return { deleted: false, orphanMediaKeys: [] };
      }
      const candidateKeys = new Set<string>();
      for (let i = memoryList.length - 1; i >= 0; i--) {
        const m = memoryList[i];
        if ((m.frameId ?? DEFAULT_FRAME_ID) === frameId) {
          if (m.mediaKey) candidateKeys.add(m.mediaKey);
          if (m.thumbKey) candidateKeys.add(m.thumbKey);
          memoryList.splice(i, 1);
        }
      }
      for (let i = reactionList.length - 1; i >= 0; i--) {
        if ((reactionList[i].frameId ?? DEFAULT_FRAME_ID) === frameId) {
          reactionList.splice(i, 1);
        }
      }
      for (let i = memberList.length - 1; i >= 0; i--) {
        if (memberList[i].frameId === frameId) memberList.splice(i, 1);
      }
      settingsMap.delete(frameId);
      frameList.splice(idx, 1);

      const orphanMediaKeys: string[] = [];
      for (const key of candidateKeys) {
        const refs = memoryList.filter((m) => m.mediaKey === key || m.thumbKey === key).length;
        if (refs === 0) orphanMediaKeys.push(key);
      }
      return { deleted: true, orphanMediaKeys };
    },

    async getSettings(frameId = DEFAULT_FRAME_ID) {
      const s = getOrCreateSettings(frameId);
      return { ...s, familyMembers: [...s.familyMembers] };
    },

    async updateSettings(patch, options) {
      const frameId = options?.frameId ?? DEFAULT_FRAME_ID;
      const bumpSync = options?.bumpSync ?? true;
      const current = getOrCreateSettings(frameId);
      const next: FrameSettingsRecord = {
        ...current,
        ...patch,
        frameId,
        familyMembers: patch.familyMembers ? [...patch.familyMembers] : [...current.familyMembers],
        syncVersion: bumpSync ? current.syncVersion + 1 : current.syncVersion,
        updatedAt: new Date().toISOString(),
      };
      settingsMap.set(frameId, next);
      return { ...next, familyMembers: [...next.familyMembers] };
    },

    async triggerRemoteReload(frameId = DEFAULT_FRAME_ID) {
      const current = getOrCreateSettings(frameId);
      current.reloadNonce += 1;
      current.syncVersion += 1;
      current.updatedAt = new Date().toISOString();
      return { syncVersion: current.syncVersion, reloadNonce: current.reloadNonce };
    },

    async listMemories(frameId = DEFAULT_FRAME_ID) {
      return memoryList
        .filter((m) => (m.frameId ?? DEFAULT_FRAME_ID) === frameId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map((m) => ({ ...m }));
    },

    async listAllMemories() {
      return [...memoryList]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map((m) => ({ ...m }));
    },

    async getMemoryById(id) {
      const found = memoryList.find((m) => m.id === id);
      return found ? { ...found } : null;
    },

    async createMemory(input) {
      const frameId = input.frameId ?? DEFAULT_FRAME_ID;
      const settings = getOrCreateSettings(frameId);
      const memory: MemoryRecord = {
        id: crypto.randomUUID(),
        frameId,
        authorUserId: input.authorUserId ?? null,
        authorName: input.authorName ?? null,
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
        sizeBytes: input.sizeBytes ?? null,
        forMorning: input.forMorning ?? false,
        seenAt: null,
        createdAt: input.createdAt ?? new Date().toISOString(),
      };
      memoryList.push(memory);
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { memory: { ...memory }, syncVersion: settings.syncVersion };
    },

    async createMemoriesForFrames(frameIds, input) {
      const uniqueIds = Array.from(new Set(frameIds.length > 0 ? frameIds : [DEFAULT_FRAME_ID]));
      const createdMemories: MemoryRecord[] = [];
      const syncVersions: Array<{ frameId: string; syncVersion: number }> = [];
      for (const frameId of uniqueIds) {
        const res = await this.createMemory({ ...input, frameId });
        createdMemories.push(res.memory);
        syncVersions.push({ frameId, syncVersion: res.syncVersion });
      }
      return { memories: createdMemories, syncVersions };
    },

    async updateMemory(id, patch) {
      const idx = memoryList.findIndex((m) => m.id === id);
      if (idx === -1) return { memory: null };
      memoryList[idx] = { ...memoryList[idx], ...patch };
      const frameId = memoryList[idx].frameId ?? DEFAULT_FRAME_ID;
      const settings = getOrCreateSettings(frameId);
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { memory: { ...memoryList[idx] }, syncVersion: settings.syncVersion };
    },

    async deleteMemory(id) {
      const idx = memoryList.findIndex((m) => m.id === id);
      if (idx === -1) return { deleted: null };
      const [deleted] = memoryList.splice(idx, 1);
      const frameId = deleted.frameId ?? DEFAULT_FRAME_ID;
      const settings = getOrCreateSettings(frameId);
      if (settings.pinnedMemoryId === id) {
        settings.pinnedMemoryId = null;
        settings.albumMode = "slideshow";
      }
      settings.syncVersion += 1;
      settings.updatedAt = new Date().toISOString();
      return { deleted, syncVersion: settings.syncVersion };
    },

    async countMediaKeyReferences(key) {
      return memoryList.filter((m) => m.mediaKey === key || m.thumbKey === key).length;
    },

    async frameOwnsMediaKey(frameId, key) {
      return memoryList.some(
        (m) => (m.frameId ?? DEFAULT_FRAME_ID) === frameId && (m.mediaKey === key || m.thumbKey === key)
      );
    },

    async markMemorySeen(id) {
      const item = memoryList.find((m) => m.id === id);
      if (!item) return null;
      if (!item.seenAt) item.seenAt = new Date().toISOString();
      return { ...item };
    },

    async markWelcomeOpened(frameId = DEFAULT_FRAME_ID) {
      const settings = getOrCreateSettings(frameId);
      if (!settings.welcomeOpenedAt) {
        settings.welcomeOpenedAt = new Date().toISOString();
        settings.updatedAt = settings.welcomeOpenedAt;
      }
      return { ...settings, familyMembers: [...settings.familyMembers] };
    },

    async touchFrameLastSeen(frameId = DEFAULT_FRAME_ID) {
      const settings = getOrCreateSettings(frameId);
      settings.lastSeenFrameAt = new Date().toISOString();
    },

    async createReaction(input) {
      const frameId = input.frameId ?? DEFAULT_FRAME_ID;
      const reaction: ReactionRecord = {
        id: crypto.randomUUID(),
        frameId,
        memoryId: input.memoryId ?? null,
        kind: input.kind,
        fromMember: input.fromMember ?? null,
        createdAt: new Date().toISOString(),
      };
      reactionList.unshift(reaction);
      return { ...reaction };
    },

    async listRecentReactions(limit = 20, frameId = DEFAULT_FRAME_ID) {
      return reactionList
        .filter((r) => (r.frameId ?? DEFAULT_FRAME_ID) === frameId)
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },

    async tryClaimPushSlot(cooldownSeconds, now = new Date(), frameId = DEFAULT_FRAME_ID) {
      const settings = getOrCreateSettings(frameId);
      const lastMs = settings.lastPushSentAt ? Date.parse(settings.lastPushSentAt) : 0;
      if (lastMs && now.getTime() - lastMs < cooldownSeconds * 1000) return false;
      settings.lastPushSentAt = now.toISOString();
      return true;
    },

    async resetPushSlot(expectedTimestamp, frameId = DEFAULT_FRAME_ID) {
      const settings = getOrCreateSettings(frameId);
      if (settings.lastPushSentAt === expectedTimestamp.toISOString()) {
        settings.lastPushSentAt = null;
      }
    },

    async upsertPushSubscription(sub) {
      const existing = subMap.get(sub.endpoint);
      subMap.set(sub.endpoint, {
        id: existing?.id ?? crypto.randomUUID(),
        userId: sub.userId ?? existing?.userId ?? null,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        userAgent: sub.userAgent ?? null,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      });
    },

    async pruneDevicePushSubscriptions(userId, keepEndpoint, userAgent) {
      const cleanUa = userAgent.trim();
      if (!userId || !cleanUa) return 0;
      let removed = 0;
      for (const [endpoint, sub] of subMap.entries()) {
        if (sub.userId === userId && sub.userAgent === cleanUa && endpoint !== keepEndpoint) {
          subMap.delete(endpoint);
          removed += 1;
        }
      }
      return removed;
    },

    async deletePushSubscription(endpoint, userId) {
      if (userId) {
        const existing = subMap.get(endpoint);
        if (!existing || existing.userId !== userId) return;
      }
      subMap.delete(endpoint);
    },

    async listPushSubscriptions(userId) {
      const all = Array.from(subMap.values());
      const filtered = userId ? all.filter((s) => s.userId === userId) : all;
      return filtered.map((s) => ({ ...s }));
    },

    async listPushSubscriptionsForFrame(frameId) {
      const memberUserIds = new Set(memberList.filter((m) => m.frameId === frameId).map((m) => m.userId));
      const all = Array.from(subMap.values());
      if (memberUserIds.size === 0) {
        return frameId === DEFAULT_FRAME_ID ? all.map((s) => ({ ...s })) : [];
      }
      return all
        .filter((s) => (s.userId ? memberUserIds.has(s.userId) : frameId === DEFAULT_FRAME_ID))
        .map((s) => ({ ...s }));
    },
  };
}
