import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const DEFAULT_FRAME_ID = "00000000-0000-4000-8000-000000000001";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isInstanceAdmin: boolean("is_instance_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const frames = pgTable("frames", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().default("Familia"),
  pairCode: text("pair_code").notNull().unique(),
  inviteCode: text("invite_code").unique(),
  r2ConfigEnc: text("r2_config_enc"),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const homeMembers = pgTable(
  "home_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    frameId: uuid("frame_id")
      .notNull()
      .references(() => frames.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "member">().notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_home_members_frame_user").on(table.frameId, table.userId),
    index("idx_home_members_user").on(table.userId),
    check("home_members_role_check", sql`${table.role} IN ('owner', 'member')`),
  ]
);

export const memories = pgTable(
  "memories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    frameId: uuid("frame_id")
      .notNull()
      .default(DEFAULT_FRAME_ID)
      .references(() => frames.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    authorName: text("author_name"),
    type: text("type").$type<"photo" | "video" | "note">().notNull(),
    caption: text("caption"),
    location: text("location"),
    locationLat: doublePrecision("location_lat"),
    locationLon: doublePrecision("location_lon"),
    mediaKey: text("media_key"),
    thumbKey: text("thumb_key"),
    mimeType: text("mime_type"),
    width: integer("width"),
    height: integer("height"),
    durationSec: integer("duration_sec"),
    sizeBytes: integer("size_bytes"),
    forMorning: boolean("for_morning").notNull().default(false),
    seenAt: timestamp("seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_memories_created_at").on(table.createdAt),
    index("idx_memories_frame_created").on(table.frameId, table.createdAt),
    check("memories_type_check", sql`${table.type} IN ('photo', 'video', 'note')`),
    check(
      "media_key_required_for_media",
      sql`(${table.type} = 'note' AND ${table.mediaKey} IS NULL) OR (${table.type} IN ('photo', 'video') AND ${table.mediaKey} IS NOT NULL)`
    ),
  ]
);

export const reactions = pgTable(
  "reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    frameId: uuid("frame_id")
      .notNull()
      .default(DEFAULT_FRAME_ID)
      .references(() => frames.id, { onDelete: "cascade" }),
    memoryId: uuid("memory_id").references(() => memories.id, { onDelete: "set null" }),
    kind: text("kind").$type<"miss_you" | "heart">().notNull(),
    fromMember: text("from_member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_reactions_created_at").on(table.createdAt),
    index("idx_reactions_frame_created").on(table.frameId, table.createdAt),
    check("reactions_kind_check", sql`${table.kind} IN ('miss_you', 'heart')`),
  ]
);

export const frameSettings = pgTable(
  "frame_settings",
  {
    frameId: uuid("frame_id")
      .primaryKey()
      .default(DEFAULT_FRAME_ID)
      .references(() => frames.id, { onDelete: "cascade" }),
    senderName: text("sender_name").notNull().default("Tu persona"),
    recipientLabel: text("recipient_label").notNull().default("casa"),
    familyMembers: jsonb("family_members").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    setupCompleted: boolean("setup_completed").notNull().default(false),
    albumMode: text("album_mode").$type<"slideshow" | "pinned">().notNull().default("slideshow"),
    pinnedMemoryId: uuid("pinned_memory_id").references(() => memories.id, { onDelete: "set null" }),
    slideshowIntervalSec: integer("slideshow_interval_sec").notNull().default(25),
    returnDate: date("return_date", { mode: "string" }),
    erasmusCity: text("erasmus_city").notNull().default("Erasmus"),
    erasmusLat: doublePrecision("erasmus_lat"),
    erasmusLon: doublePrecision("erasmus_lon"),
    homeCity: text("home_city"),
    homeLat: doublePrecision("home_lat"),
    homeLon: doublePrecision("home_lon"),
    nightStart: text("night_start").notNull().default("23:00"),
    nightEnd: text("night_end").notNull().default("08:00"),
    welcomeLetter: text("welcome_letter")
      .notNull()
      .default(
        "A partir de hoy, esta es vuestra ventana a mi viaje. Cada vez que miréis el marco, estaré un poco más cerquica."
      ),
    welcomeOpenedAt: timestamp("welcome_opened_at", { withTimezone: true }),
    lastSeenFrameAt: timestamp("last_seen_frame_at", { withTimezone: true }),
    lastPushSentAt: timestamp("last_push_sent_at", { withTimezone: true }),
    reloadNonce: integer("reload_nonce").notNull().default(0),
    syncVersion: integer("sync_version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("frame_settings_album_mode", sql`${table.albumMode} IN ('slideshow', 'pinned')`),
    check("frame_settings_interval", sql`${table.slideshowIntervalSec} BETWEEN 8 AND 600`),
  ]
);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
