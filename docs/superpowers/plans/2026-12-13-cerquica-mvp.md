# Cerquica MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build Cerquica, an open-source, self-hostable PWA digital photo frame (`/marco`) and mobile sender (`/enviar`) with photos, videos with sound, notes, cumulative gift unboxing, periodic countdown slides, an offline interactive 3D globe, and "miss you" alerts.

**Architecture:** Single Next.js App Router (TypeScript + Tailwind CSS) application deployed on Vercel, backed by Neon Postgres (via Drizzle ORM) for metadata/settings and Cloudflare R2 (via S3 presigned URLs) for zero-egress media storage. The frame stays 0 €/month on Neon by polling a tiny `sync/version.json` file on R2 every 25 seconds and only querying Neon when `version` changes, while caching photos/thumbnails locally via Service Worker and metadata in IndexedDB.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Drizzle ORM, `@neondatabase/serverless`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `zod`, `web-push`, `d3-geo`, `topojson-client`, `world-atlas`, `vitest`, `@testing-library/react`.

**Spec:** [2026-12-13-cerquica-design.md](../specs/2026-12-13-cerquica-design.md)

## Global Constraints

- **Node / Package Manager:** Node `>=20` (tested on `v24.13.0`), `npm`.
- **Open-Source Cleanliness:** Zero hardcoded personal names, cities, dates, or secrets anywhere in source code. Every personal string comes from `frame_settings` (`sender_name`, `recipient_label`, `family_members`, `erasmus_city`, `home_city`, `welcome_letter`, `setup_completed`) or environment variables. First launch of `/enviar` (`setup_completed === false`) walks the owner through a 4-step onboarding questionnaire (names & family members → current city, home city & optional return date → welcome letter & night hours → tablet pairing link/code).
- **Notifications:** Native Web Push (VAPID) only — no Telegram Bot code or env vars. Include a short iOS reminder to install the PWA to Home Screen before enabling push.
- **Family Members on "Miss You":** `frame_settings.family_members` (string[]) lets `/marco` display big name buttons when tapping ❤️ (recording `reactions.from_member` and sending `"❤️ <Name> te echa de menos"` via Web Push); if `family_members` is empty, ❤️ sends immediately without asking who tapped.
- **Target Hardware:** Lenovo Tab M10 3rd Gen (10.1" IPS `1920×1200`, 3 GB RAM, Android 12+, Fully Kiosk Browser). No WebGL for the 3D globe — strictly 2D `<canvas>` with `d3-geo` + bundled `world-atlas/countries-110m.json`.
- **Typography & Palette:** Self-hosted via `next/font/google`: `Fraunces` (editorial serif/italic for letters, notes, countdown) and `Plus Jakarta Sans` (UI). Colors: frame canvas `#161211`, paper `#FBF6EE`, paper border `#E7DBC8`, ink `#3B2A2E`, muted ink `#7A6569`, terracotta accent `#C8636B`.
- **Captions on Media:** Direct warm-white text in the bottom-right corner over a soft dark `radial-gradient` corner vignette — no opaque card/box over photos or videos.
- **Frame Menu Gesture:** Initial/idle state is 100% clean frame mode; menu opens strictly on vertical `swipe up` (≥ 60 px), auto-hides after 12 s, and shows a 2.5 s subtle bottom hint on single photo tap. Touch targets in `/marco` ≥ `56×56 px`.
- **Gift Queue Rule:** Any `seen_at === null` memory locks `/marco` into the cumulative gift screen (`"${sender_name} os ha mandado algo"`) and prevents returning to normal slideshow until all pending gifts are opened in FIFO order.
- **Neon Cost Protection:** Only `/api/sender/*` mutations bump `sync_version` and overwrite `sync/version.json` on R2 (`Cache-Control: no-store`). Frame-originated `seen`, `welcome-open`, and `pin` endpoints never rewrite `sync/version.json`.
- **Video Range Compatibility:** Service Worker caches `200 OK` images/thumbnails only (LRU 250) and never intercepts `206 Partial Content` video range requests.

## Review Focus

1. **Cross-midnight night window in `Europe/Madrid`:** `23:00`–`08:00` must evaluate in `Europe/Madrid` local time (never UTC) and handle `23:30`, `00:00`, `03:15`, and `08:00` boundaries accurately → pinned in Task 3 (`frame-logic.test.ts`).
2. **New gift arriving mid-unboxing:** When a new memory arrives while the family is already viewing gift 1 of 2, the queue appends it in FIFO order and does not exit gift mode until `unread.length === 0` → pinned in Task 3 (`frame-logic.test.ts`) and Task 9 (`MarcoClient.test.tsx`).
3. **Memories without coordinates and >100 MB / invalid MIME uploads:** Text-only `location` with `null` coordinates must be ignored cleanly by globe clustering; invalid MIME or >100 MB video upload requests must return `400` → pinned in Task 3 (`globe-logic.test.ts`) and Task 5 (`r2.test.ts`).
4. **Mismatched secret length and tampered/expired cookies:** `constantTimeEquals` must never throw `RangeError` when lengths differ; altered or expired cookies must return `null` / `401` → pinned in Task 4 (`auth.test.ts`).
5. **External service failures (Open-Meteo timeout/500, R2 delete error, expired Web Push 410):** Weather returns `null` within 4 s without throwing; R2 delete errors log a warning without blocking DB deletion; stale push subscriptions (`404`/`410`) are automatically removed → pinned in Task 5 (`weather.test.ts`, `notifications.test.ts`) and Task 6 (`sender.test.ts`).

---

## File Structure Overview

- **Foundation & Config:** `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `drizzle.config.ts`, `LICENSE`, `.env.example`, `src/lib/env.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `src/app/manifest.ts`
- **Data Layer:** `src/db/schema.ts`, `src/db/index.ts`, `src/db/repository.ts`, `src/db/migrations/0000_init.sql`
- **Pure Domain Logic:** `src/lib/frame-logic.ts`, `src/lib/globe-logic.ts`
- **Auth & Security:** `src/lib/auth.ts`, `src/middleware.ts`, `src/app/api/auth/{login,logout,pair}/route.ts`
- **External Integrations:** `src/lib/r2.ts`, `src/lib/notifications.ts`, `src/lib/weather.ts`
- **API Endpoints:** `src/app/api/sender/{upload-url,memories,memories/[id],geocode,settings,reactions,push}/route.ts`, `src/app/api/frame/{state,seen,welcome-open,pin,reactions,weather}/route.ts`
- **Offline & Client Media:** `public/sw.js`, `public/icons/*`, `src/lib/offline-store.ts`, `src/lib/media-client.ts`
- **Frame UI (`/marco`):** `src/app/marco/page.tsx`, `MarcoClient.tsx`, `components/{ErrorBoundary,CartaEstreno,RegaloPendiente,VisorCuadro,PostalCuentaAtras,ControlesMarco,GaleriaMarco,GloboInteractivo,ModoNoche}.tsx`
- **Sender UI (`/enviar`):** `src/app/enviar/login/page.tsx`, `src/app/enviar/page.tsx`, `EnviarClient.tsx`, `components/{FormularioMedia,FormularioNota,SelectorUbicacion,PanelMarco,HistorialRecuerdos}.tsx`

---

### Task 1: Project Scaffold, Config, Environment Validation & Open-Source Foundations

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `LICENSE`, `.env.example`
- Create: `src/lib/env.ts`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/manifest.ts`, `src/app/page.tsx`
- Create: `public/icons/icon-192.png`, `public/icons/icon-512.png`
- Test: `src/lib/env.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `getServerEnv(source?: NodeJS.ProcessEnv): ServerEnv`
  - `getPublicEnv(source?: NodeJS.ProcessEnv): PublicEnv`
  - Tailwind CSS tokens (`--color-canvas`, `--color-paper`, `--color-paper-border`, `--color-ink`, `--color-ink-muted`, `--color-accent`) and font variables (`--font-fraunces`, `--font-sans`)

- [ ] **Step 1: Initialize Next.js 15 TypeScript project & install dependencies**

Create `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `vitest.config.ts`, `LICENSE` (MIT), and `.env.example` (all env keys from Spec §7 with comments), then install dependencies:
- Runtime: `next`, `react`, `react-dom`, `drizzle-orm`, `@neondatabase/serverless`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `zod`, `web-push`, `d3-geo`, `topojson-client`, `world-atlas`, `lucide-react`
- Dev: `typescript`, `@types/node`, `@types/react`, `@types/react-dom`, `@types/web-push`, `@types/d3-geo`, `@types/topojson-client`, `tailwindcss`, `@tailwindcss/postcss`, `drizzle-kit`, `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `eslint`, `eslint-config-next`

Run: `npm install`
Expected: exits 0 with `node_modules/` installed.

- [ ] **Step 2: Write the failing test in `src/lib/env.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { getServerEnv } from "./env";

const VALID_ENV = {
  DATABASE_URL: "postgres://user:pass@host/db?sslmode=require",
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "key123",
  R2_SECRET_ACCESS_KEY: "sec123",
  R2_BUCKET_NAME: "cerquica",
  R2_PUBLIC_URL: "https://media.example.com",
  NEXT_PUBLIC_R2_PUBLIC_URL: "https://media.example.com",
  SESSION_SECRET: "a".repeat(32),
  SENDER_PASSWORD: "secret-password",
  FRAME_PAIR_SECRET: "pair-123456",
};

describe("getServerEnv", () => {
  it("parses valid required env and strips trailing slash from R2_PUBLIC_URL", () => {
    const env = getServerEnv({ ...VALID_ENV, R2_PUBLIC_URL: "https://media.example.com/" });
    expect(env.R2_PUBLIC_URL).toBe("https://media.example.com");
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
  });

  it("throws when SESSION_SECRET is shorter than 32 chars or required keys are missing", () => {
    expect(() => getServerEnv({ ...VALID_ENV, SESSION_SECRET: "short" })).toThrow();
    expect(() => getServerEnv({})).toThrow();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/lib/env.test.ts`
Expected: FAIL with module `./env` not found.

- [ ] **Step 4: Implement `src/lib/env.ts`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/manifest.ts`, `src/app/page.tsx`, and PWA icons**

- `src/lib/env.ts`: implement `getServerEnv` and `getPublicEnv` with Zod, enforcing `SESSION_SECRET` ≥ 32 chars, valid HTTPS/HTTP URLs, stripping trailing slashes on `R2_PUBLIC_URL` / `NEXT_PUBLIC_R2_PUBLIC_URL`, and making VAPID + Telegram vars optional.
- `src/app/layout.tsx`: load `Fraunces` and `Plus_Jakarta_Sans` via `next/font/google`, configure viewport/PWA metadata (`appleWebApp`, `themeColor: "#161211"`).
- `src/app/manifest.ts`: export `MetadataRoute.Manifest` (`name: "Cerquica"`, `display: "standalone"`, `background_color: "#161211"`, `theme_color: "#161211"`, icons 192 & 512).
- `src/app/globals.css`: Tailwind v4 `@import "tailwindcss";` + `@theme` tokens (`#161211`, `#FBF6EE`, `#E7DBC8`, `#3B2A2E`, `#7A6569`, `#C8636B`).
- Generate clean warm-terracotta PNG icons in `public/icons/icon-192.png` and `public/icons/icon-512.png`.

- [ ] **Step 5: Run tests and verify build**

Run: `npx vitest run src/lib/env.test.ts && npx tsc --noEmit`
Expected: PASS (2 tests) and 0 TypeScript errors.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json next.config.ts postcss.config.mjs vitest.config.ts LICENSE .env.example src/ public/icons/
git commit -m "chore: scaffold Next.js PWA foundation, env validation, and MIT license"
```

---

### Task 2: Database Schema (Neon Postgres + Drizzle) & Repository Abstraction

**Files:**
- Create: `drizzle.config.ts`, `src/db/schema.ts`, `src/db/index.ts`, `src/db/repository.ts`, `src/db/migrations/0000_init.sql`
- Test: `src/db/schema.test.ts`

**Interfaces:**
- Consumes: `getServerEnv` from `src/lib/env.ts`
- Produces:
  - Drizzle tables: `memories`, `reactions` (with `from_member TEXT`), `frameSettings` (with `family_members JSONB DEFAULT '[]'` and `setup_completed BOOLEAN DEFAULT FALSE`), `pushSubscriptions`
  - Types: `MemoryRecord`, `NewMemoryInput`, `ReactionRecord`, `FrameSettingsRecord`, `UpdateSettingsInput`, `PushSubscriptionRecord`
  - Interface `CerquicaRepository` + `createDbRepository(db)` + `createInMemoryRepository()` (for fast isolated API tests):
    - `getSettings(): Promise<FrameSettingsRecord>`
    - `updateSettings(patch: UpdateSettingsInput, options?: { bumpSync?: boolean }): Promise<FrameSettingsRecord>`
    - `listMemories(): Promise<MemoryRecord[]>` (newest first)
    - `getMemoryById(id: string): Promise<MemoryRecord | null>`
    - `createMemory(input: NewMemoryInput): Promise<{ memory: MemoryRecord; syncVersion: number }>`
    - `updateMemory(id: string, patch: { caption?: string | null; location?: string | null; locationLat?: number | null; locationLon?: number | null }): Promise<{ memory: MemoryRecord | null; syncVersion?: number }>`
    - `deleteMemory(id: string): Promise<{ deleted: MemoryRecord | null; syncVersion?: number }>`
    - `markMemorySeen(id: string): Promise<MemoryRecord | null>`
    - `markWelcomeOpened(): Promise<FrameSettingsRecord>`
    - `touchFrameLastSeen(): Promise<void>`
    - `createReaction(input: { kind: "miss_you" | "heart"; memoryId?: string | null; fromMember?: string | null }): Promise<ReactionRecord>`
    - `listRecentReactions(limit?: number): Promise<ReactionRecord[]>`
    - `tryClaimPushSlot(cooldownSeconds: number): Promise<boolean>`
    - `upsertPushSubscription(sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null }): Promise<void>`
    - `deletePushSubscription(endpoint: string): Promise<void>`
    - `listPushSubscriptions(): Promise<PushSubscriptionRecord[]>`

- [ ] **Step 1: Write the failing test in `src/db/schema.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { createInMemoryRepository } from "./repository";

describe("CerquicaRepository contract", () => {
  it("initializes default open-source frame settings with no hardcoded personal names", async () => {
    const repo = createInMemoryRepository();
    const settings = await repo.getSettings();
    expect(settings.senderName).toBe("Tu persona");
    expect(settings.recipientLabel).toBe("casa");
    expect(settings.albumMode).toBe("slideshow");
    expect(settings.slideshowIntervalSec).toBe(25);
    expect(settings.syncVersion).toBe(1);
    expect(settings.welcomeOpenedAt).toBeNull();
  });

  it("increments syncVersion on create/delete memory and clears pinnedMemoryId on delete", async () => {
    const repo = createInMemoryRepository();
    const { memory, syncVersion } = await repo.createMemory({
      type: "photo",
      caption: "Hola",
      location: "Praga",
      locationLat: 50.0755,
      locationLon: 14.4378,
      mediaKey: "media/1.webp",
      thumbKey: "thumbs/1.jpg",
      mimeType: "image/webp",
    });
    expect(syncVersion).toBe(2);
    await repo.updateSettings({ albumMode: "pinned", pinnedMemoryId: memory.id }, { bumpSync: false });
    const del = await repo.deleteMemory(memory.id);
    expect(del.deleted?.id).toBe(memory.id);
    expect(del.syncVersion).toBe(3);
    const after = await repo.getSettings();
    expect(after.pinnedMemoryId).toBeNull();
    expect(after.albumMode).toBe("slideshow");
  });

  it("does not increment syncVersion on markMemorySeen or markWelcomeOpened", async () => {
    const repo = createInMemoryRepository();
    const { memory, syncVersion } = await repo.createMemory({ type: "note", caption: "Buenos días" });
    await repo.markMemorySeen(memory.id);
    await repo.markWelcomeOpened();
    const settings = await repo.getSettings();
    expect(settings.syncVersion).toBe(syncVersion);
    expect(settings.welcomeOpenedAt).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/db/schema.test.ts`
Expected: FAIL with `./repository` not found.

- [ ] **Step 3: Implement `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`, `src/db/migrations/0000_init.sql`, and `src/db/repository.ts`**

- Implement the 4 Drizzle Postgres tables matching Spec §6 verbatim (including `sender_name`, `recipient_label`, `location_lat`, `location_lon`, `home_city`, `home_lat`, `home_lon`).
- Write `src/db/migrations/0000_init.sql` with exact SQL DDL and constraints from Spec §6 + `INSERT INTO frame_settings (id) VALUES (1) ON CONFLICT DO NOTHING;`.
- Implement `createDbRepository(db)` (using Neon HTTP driver + atomic `sync_version = sync_version + 1` updates) and `createInMemoryRepository()` implementing the exact `CerquicaRepository` interface.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/db/schema.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add drizzle.config.ts src/db/
git commit -m "feat(db): add Neon Drizzle schema, initial SQL migration, and repository"
```

---

### Task 3: Pure Domain Logic — Frame State Machine & Interactive Globe Clustering

**Files:**
- Create: `src/lib/frame-logic.ts`, `src/lib/globe-logic.ts`
- Test: `src/lib/frame-logic.test.ts`, `src/lib/globe-logic.test.ts`

**Interfaces:**
- Consumes: `MemoryRecord`, `FrameSettingsRecord` from `src/db/repository.ts`
- Produces:
  - `isNightTime(now: Date, nightStart: string, nightEnd: string, timeZone?: string): boolean` (defaults `timeZone = "Europe/Madrid"`)
  - `calculateDaysUntilReturn(returnDate: string | null, now: Date, timeZone?: string): number | null`
  - `getUnreadQueue(memories: MemoryRecord[]): MemoryRecord[]` (strict FIFO: oldest `createdAt` first among `seenAt === null`)
  - `resolveFrameMode(settings: FrameSettingsRecord, memories: MemoryRecord[], now: Date): { mode: "welcome" | "night" | "gift_inbox" | "empty" | "frame"; unreadQueue: MemoryRecord[]; isMorningGift: boolean }`
  - `buildSlideshowDeck(memories: MemoryRecord[], settings: FrameSettingsRecord, now: Date): SlideshowItem[]` (interleaves `{ kind: "countdown", daysLeft }` every 5 memories when `daysLeft !== null && daysLeft >= 0`; returns single pinned item when `albumMode === "pinned"`)
  - `haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number`
  - `clusterMemoriesForGlobe(memories: MemoryRecord[], radiusKm?: number): GlobePin[]` (default `radiusKm = 15`; ignores memories with null lat/lon)
  - `getRecentLocations(memories: MemoryRecord[], limit?: number): SavedLocation[]`

- [ ] **Step 1: Write failing tests in `src/lib/frame-logic.test.ts` and `src/lib/globe-logic.test.ts`**

Pin Review Focus #1 (cross-midnight `Europe/Madrid` night window), #2 (FIFO cumulative gift queue blocking return to slideshow even when a 3rd gift arrives mid-unboxing), and #3 (memories without coordinates ignored + <15 km proximity clustering + Haversine distance):

```ts
// src/lib/frame-logic.test.ts
import { describe, expect, it } from "vitest";
import { buildSlideshowDeck, calculateDaysUntilReturn, isNightTime, resolveFrameMode } from "./frame-logic";

describe("isNightTime (Europe/Madrid)", () => {
  it("evaluates cross-midnight 23:00-08:00 in Europe/Madrid regardless of UTC", () => {
    // 22:30 UTC in December = 23:30 CET (Madrid) -> night
    expect(isNightTime(new Date("2026-12-20T22:30:00Z"), "23:00", "08:00")).toBe(true);
    // 02:15 UTC = 03:15 CET -> night
    expect(isNightTime(new Date("2026-12-21T02:15:00Z"), "23:00", "08:00")).toBe(true);
    // 07:00 UTC = 08:00 CET -> day (end exclusive)
    expect(isNightTime(new Date("2026-12-21T07:00:00Z"), "23:00", "08:00")).toBe(false);
  });
});

describe("resolveFrameMode & FIFO cumulative gifts", () => {
  it("prioritizes welcome -> night -> gift_inbox (FIFO) -> frame", () => {
    const baseSettings = {
      id: 1, senderName: "Juan", recipientLabel: "casa", albumMode: "slideshow" as const,
      pinnedMemoryId: null, slideshowIntervalSec: 25, returnDate: "2027-02-01",
      erasmusCity: "Cracovia", erasmusLat: 50.06, erasmusLon: 19.94,
      homeCity: "Madrid", homeLat: 40.42, homeLon: -3.7,
      nightStart: "23:00", nightEnd: "08:00", welcomeLetter: "Hola",
      welcomeOpenedAt: "2026-12-25T09:00:00Z", lastSeenFrameAt: null,
      lastPushSentAt: null, syncVersion: 1, updatedAt: "2026-12-25T09:00:00Z",
    };
    const m1 = { id: "1", type: "photo" as const, caption: "A", location: null, locationLat: null, locationLon: null, mediaKey: "m/1", thumbKey: null, mimeType: "image/webp", width: 800, height: 600, durationSec: null, forMorning: false, seenAt: null, createdAt: "2026-12-25T10:00:00Z" };
    const m2 = { ...m1, id: "2", caption: "B", createdAt: "2026-12-25T10:05:00Z" };
    const m3 = { ...m1, id: "3", caption: "C", createdAt: "2026-12-25T10:10:00Z" };
    const noon = new Date("2026-12-25T11:00:00Z");

    const r1 = resolveFrameMode(baseSettings, [m2, m1], noon);
    expect(r1.mode).toBe("gift_inbox");
    expect(r1.unreadQueue.map((m) => m.id)).toEqual(["1", "2"]);

    // After marking m1 seen while m3 arrives mid-unboxing, mode stays gift_inbox in FIFO order [2, 3]
    const r2 = resolveFrameMode(baseSettings, [m3, m2, { ...m1, seenAt: "2026-12-25T11:01:00Z" }], noon);
    expect(r2.mode).toBe("gift_inbox");
    expect(r2.unreadQueue.map((m) => m.id)).toEqual(["2", "3"]);
  });

  it("interleaves a countdown slide every 5 memories in slideshow mode", () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      id: String(i), type: "photo" as const, caption: null, location: null, locationLat: null, locationLon: null,
      mediaKey: `m/${i}`, thumbKey: null, mimeType: "image/webp", width: 800, height: 600, durationSec: null,
      forMorning: false, seenAt: "2026-12-25T10:00:00Z", createdAt: `2026-12-25T10:0${i}:00Z`,
    }));
    const deck = buildSlideshowDeck(items, { albumMode: "slideshow", pinnedMemoryId: null, returnDate: "2027-01-10" } as never, new Date("2026-12-25T12:00:00Z"));
    expect(deck[5]).toEqual({ kind: "countdown", daysLeft: 16 });
    expect(calculateDaysUntilReturn("2026-12-25", new Date("2026-12-25T12:00:00Z"))).toBe(0);
  });
});
```

```ts
// src/lib/globe-logic.test.ts
import { describe, expect, it } from "vitest";
import { clusterMemoriesForGlobe, haversineKm } from "./globe-logic";

describe("globe-logic", () => {
  it("clusters memories within 15 km, ignores null coordinates, and computes Haversine distance", () => {
    const memories = [
      { id: "1", type: "photo", location: "Cracovia", locationLat: 50.0647, locationLon: 19.945, thumbKey: "t/1", createdAt: "2026-12-01T10:00:00Z" },
      { id: "2", type: "video", location: "Cracovia Centro", locationLat: 50.0619, locationLon: 19.9368, thumbKey: "t/2", createdAt: "2026-12-02T10:00:00Z" },
      { id: "3", type: "photo", location: "Praga", locationLat: 50.0755, locationLon: 14.4378, thumbKey: "t/3", createdAt: "2026-12-03T10:00:00Z" },
      { id: "4", type: "note", location: "Sin coords", locationLat: null, locationLon: null, thumbKey: null, createdAt: "2026-12-04T10:00:00Z" },
    ] as never[];

    const pins = clusterMemoriesForGlobe(memories, 15);
    expect(pins).toHaveLength(2);
    expect(pins.find((p) => p.memoryIds.includes("1"))?.count).toBe(2);
    expect(Math.round(haversineKm(40.4168, -3.7038, 50.0647, 19.945))).toBeGreaterThan(2000);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/frame-logic.test.ts src/lib/globe-logic.test.ts`
Expected: FAIL with modules not found.

- [ ] **Step 3: Implement `src/lib/frame-logic.ts` and `src/lib/globe-logic.ts`**

- `isNightTime`: extract `HH:mm` in `Europe/Madrid` via `Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false })` and handle both cross-midnight (`start > end`) and same-day windows.
- `resolveFrameMode`: enforce strict priority `welcome` → `night` → `gift_inbox` (sets `isMorningGift: unreadQueue.some((m) => m.forMorning)`) → `empty` → `frame`.
- `clusterMemoriesForGlobe`: greedy centroid clustering within `radiusKm` (default 15 km), preserving most frequent/recent place name and latest `thumbKey`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/frame-logic.test.ts src/lib/globe-logic.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/frame-logic.ts src/lib/frame-logic.test.ts src/lib/globe-logic.ts src/lib/globe-logic.test.ts
git commit -m "feat(domain): add frame state machine, gift queue, countdown deck, and globe clustering"
```

---

### Task 4: Authentication, Cookie Signing, Middleware & Auth API Routes

**Files:**
- Create: `src/lib/auth.ts`, `src/middleware.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/pair/route.ts`
- Test: `src/lib/auth.test.ts`, `src/app/api/auth/auth.test.ts`

**Interfaces:**
- Consumes: `getServerEnv` from `src/lib/env.ts`
- Produces:
  - Constants: `SENDER_COOKIE = "cerquica_sender"`, `FRAME_COOKIE = "cerquica_frame"`
  - `constantTimeEquals(a: string, b: string): boolean` (SHA-256 digest + `timingSafeEqual`, safe on mismatched lengths)
  - `signSessionToken(role: "sender" | "frame", secret: string, ttlSeconds: number, nowSec?: number): Promise<string>` (Web Crypto HMAC-SHA256 so it works identically in Node AND Next.js Edge Middleware)
  - `verifySessionToken(token: string | undefined, expectedRoles: ("sender" | "frame")[], secret: string, nowSec?: number): Promise<{ role: "sender" | "frame" } | null>`
  - `requireSender(request: Request): Promise<NextResponse | null>`
  - `requireFrameOrSender(request: Request): Promise<NextResponse | null>`

- [ ] **Step 1: Write failing tests in `src/lib/auth.test.ts` and `src/app/api/auth/auth.test.ts`**

Pin Review Focus #4 (mismatched lengths never throw, tampered/expired tokens rejected, `GET /api/auth/pair?pair=...` sets `HttpOnly` `cerquica_frame` cookie and redirects to `/marco` stripping query param, wrong secret returns `401`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/auth.test.ts src/app/api/auth/auth.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/auth.ts`, `src/middleware.ts`, and `/api/auth/{login,logout,pair}/route.ts`**

- Use `crypto.subtle` (`HMAC` SHA-256) in `src/lib/auth.ts` so `src/middleware.ts` can verify cookies in Edge runtime without Node-only imports.
- `src/middleware.ts`:
  - `/marco?pair=...` → redirect to `/api/auth/pair?pair=...` so the Route Handler sets the `HttpOnly` cookie and redirects cleanly back to `/marco`.
  - `/enviar` (excluding `/enviar/login`) without valid `cerquica_sender` → redirect to `/enviar/login`.
  - `/` → redirect to `/marco` if `cerquica_frame`, `/enviar` if `cerquica_sender`, else `/enviar/login`.
- `POST /api/auth/login`: verifies `SENDER_PASSWORD`, sets 90-day `cerquica_sender` cookie.
- `GET` & `POST /api/auth/pair`: verifies `FRAME_PAIR_SECRET`, sets 365-day `cerquica_frame` cookie (`GET` redirects 302 to `/marco`, `POST` returns `{ ok: true }`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/auth.test.ts src/app/api/auth/auth.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth.ts src/lib/auth.test.ts src/middleware.ts src/app/api/auth/
git commit -m "feat(auth): add HMAC cookie sessions, frame pairing flow, and middleware"
```

---

### Task 5: Cloudflare R2 Client, Notifications (Web Push + Telegram) & Open-Meteo Weather/Geocoding

**Files:**
- Create: `src/lib/r2.ts`, `src/lib/notifications.ts`, `src/lib/weather.ts`
- Test: `src/lib/r2.test.ts`, `src/lib/notifications.test.ts`, `src/lib/weather.test.ts`

**Interfaces:**
- Consumes: `getServerEnv` from `src/lib/env.ts`, `CerquicaRepository` from `src/db/repository.ts`
- Produces:
  - `validateUploadRequest(input: { kind: "photo" | "video"; mimeType: string; sizeBytes: number }): { ok: true; ext: string } | { ok: false; error: string }` (photo max 15 MB `image/webp|jpeg|png`; video max 100 MB `video/mp4|webm|quicktime`)
  - `interface R2Service`:
    - `createPresignedUpload(input: { kind: "photo" | "video"; mimeType: string; sizeBytes: number; includeThumb: boolean }): Promise<{ uploadUrl: string; key: string; thumbUploadUrl?: string; thumbKey?: string }>`
    - `publishSyncVersion(payload: { version: number; latestMemoryId: string | null; updatedAt: string }): Promise<void>` (writes `sync/version.json` with `Cache-Control: no-store`)
    - `deleteKeys(keys: string[]): Promise<void>` (best-effort, logs on error without throwing)
  - `notifyMissYou(repo: CerquicaRepository, input: { senderName: string; recipientLabel: string; fromMember?: string | null; caption?: string | null }, deps?: NotificationDeps): Promise<{ notified: boolean; throttled: boolean }>` (60 s cooldown, Web Push only, prunes 404/410 push subscriptions)
  - `getWeatherForCoords(lat: number, lon: number, city: string, fetcher?: typeof fetch): Promise<WeatherInfo | null>` (30 min cache, 4 s AbortSignal timeout, maps WMO codes to Spanish label + icon key)
  - `geocodeCity(query: string, fetcher?: typeof fetch): Promise<GeocodeResult[]>` (Open-Meteo Geocoding API, Spanish results, max 6)

- [ ] **Step 1: Write failing tests in `src/lib/r2.test.ts`, `src/lib/notifications.test.ts`, and `src/lib/weather.test.ts`**

Pin Review Focus #3 (reject >100 MB video & invalid MIME) and #5 (Open-Meteo 500/timeout returns `null`; Web Push `410` deletes stale subscription; 60 s throttle skips duplicate alert; R2 `deleteKeys` swallows storage error cleanly).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/r2.test.ts src/lib/notifications.test.ts src/lib/weather.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/r2.ts`, `src/lib/notifications.ts`, and `src/lib/weather.ts`**

- `src/lib/r2.ts`: configure `S3Client` with `region: "auto"` and `endpoint: https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`; set `CacheControl: "public, max-age=31536000, immutable"` on media presigned PUTs and `CacheControl: "no-store"` on `sync/version.json`.
- `src/lib/notifications.ts`: call `repo.tryClaimPushSlot(60)`, dispatch Web Push via `web-push` (pruning `404`/`410` endpoints via `repo.deletePushSubscription`), and POST to Telegram Bot API if configured.
- `src/lib/weather.ts`: map Open-Meteo WMO codes (0–1 clear, 2–3 cloudy, 45–48 fog, 51–67/80–82 rain, 71–77/85–86 snow, 95–99 storm) and cache per `lat,lon` key for 30 min.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/r2.test.ts src/lib/notifications.test.ts src/lib/weather.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/r2.ts src/lib/r2.test.ts src/lib/notifications.ts src/lib/notifications.test.ts src/lib/weather.ts src/lib/weather.test.ts
git commit -m "feat(integrations): add Cloudflare R2 presign/sync, Web Push/Telegram, and Open-Meteo"
```

---

### Task 6: Sender & Frame REST API Routes

**Files:**
- Create: `src/app/api/sender/upload-url/route.ts`, `src/app/api/sender/memories/route.ts`, `src/app/api/sender/memories/[id]/route.ts`, `src/app/api/sender/geocode/route.ts`, `src/app/api/sender/settings/route.ts`, `src/app/api/sender/reactions/route.ts`, `src/app/api/sender/push/route.ts`
- Create: `src/app/api/frame/state/route.ts`, `src/app/api/frame/seen/route.ts`, `src/app/api/frame/welcome-open/route.ts`, `src/app/api/frame/pin/route.ts`, `src/app/api/frame/reactions/route.ts`, `src/app/api/frame/weather/route.ts`
- Create: `src/lib/runtime.ts` (lazy singleton wiring `getRepo()` + `getR2()` for route handlers, overridable in tests)
- Test: `src/app/api/sender/sender.test.ts`, `src/app/api/frame/frame.test.ts`

**Interfaces:**
- Consumes: `CerquicaRepository`, `requireSender`, `requireFrameOrSender`, `R2Service`, `notifyMissYou`, `getWeatherForCoords`, `geocodeCity`
- Produces: Full REST API contract matching Spec §2, §4, §6:
  - `POST /api/sender/upload-url` → `200 { uploadUrl, key, thumbUploadUrl?, thumbKey? }`
  - `GET /api/sender/memories` → `200 { memories }`
  - `POST /api/sender/memories` → `201 { memory, syncVersion }` (publishes `sync/version.json`; if `location` has no coords, best-effort geocode)
  - `PATCH /api/sender/memories/[id]` → `200 { memory }` (publishes `sync/version.json`)
  - `DELETE /api/sender/memories/[id]` → `200 { ok: true }` (best-effort R2 delete + publishes `sync/version.json`)
  - `GET /api/sender/geocode?q=...` → `200 { results }`
  - `GET / PATCH /api/sender/settings` → `200 { settings }` (auto-geocodes `erasmusCity` / `homeCity`, supports `resetWelcome: true`, publishes `sync/version.json`)
  - `GET /api/sender/reactions` → `200 { reactions }`
  - `POST / DELETE /api/sender/push` → `200 { ok: true }`
  - `GET /api/frame/state` → `200 { settings, memories, unreadQueue }` (updates `last_seen_frame_at`)
  - `POST /api/frame/seen` → `200 { memory }` (no `sync/version.json` rewrite)
  - `POST /api/frame/welcome-open` → `200 { settings }` (no `sync/version.json` rewrite)
  - `POST /api/frame/pin` → `200 { settings }` (no `sync/version.json` rewrite)
  - `POST /api/frame/reactions` → `201 { reaction, notified }`
  - `GET /api/frame/weather` → `200 { weather }`

- [ ] **Step 1: Write failing tests in `src/app/api/sender/sender.test.ts` and `src/app/api/frame/frame.test.ts`**

Verify:
- Unauthenticated requests to `/api/sender/*` and `/api/frame/*` return `401`.
- Creating, updating, and deleting memories publish `sync/version.json`; deleting succeeds even if R2 `deleteKeys` fails (Review Focus #5).
- Updating `erasmusCity`/`homeCity` auto-resolves coordinates; `resetWelcome: true` sets `welcomeOpenedAt = null`.
- `POST /api/frame/seen`, `/welcome-open`, `/pin` update Neon without calling `publishSyncVersion`.
- `POST /api/frame/reactions` stores reaction and calls `notifyMissYou`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/app/api/sender/sender.test.ts src/app/api/frame/frame.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/runtime.ts` and all 13 API route handlers**

Validate every request body with Zod schemas (caption ≤ 280 for photo/video, ≤ 600 for note, location ≤ 60, welcomeLetter ≤ 3000, slideshowIntervalSec 8..600).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/app/api/sender/sender.test.ts src/app/api/frame/frame.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/runtime.ts src/app/api/sender/ src/app/api/frame/
git commit -m "feat(api): implement sender and frame REST routes with Zod validation"
```

---

### Task 7: PWA Service Worker, Offline IndexedDB Store & Client Media Preparation

**Files:**
- Create: `public/sw.js`, `src/lib/offline-store.ts`, `src/lib/media-client.ts`
- Test: `src/lib/offline-store.test.ts`, `src/lib/media-client.test.ts`

**Interfaces:**
- Consumes: `FrameSettingsRecord`, `MemoryRecord` from `src/db/repository.ts`
- Produces:
  - `public/sw.js`: `cerquica-shell-v1`, `cerquica-photos-v1` (Cache-First + LRU 250 for `200 OK` R2 image/thumb responses only; never intercepts `206` or video range requests; Network-Only for `sync/version.json` & `/api/*`), `push` + `notificationclick` handlers opening `/enviar`.
  - `saveCachedFrameState(state: CachedFrameState): Promise<void>` and `loadCachedFrameState(): Promise<CachedFrameState | null>` (IndexedDB with graceful `localStorage` fallback).
  - `preparePhotoForUpload(file: File): Promise<{ blob: Blob; thumbBlob: Blob; width: number; height: number; mimeType: string }>` (resizes ≤ 1920 px WebP/JPEG q=0.85 + 480 px JPEG thumb)
  - `prepareVideoForUpload(file: File): Promise<{ file: File; thumbBlob: Blob | null; durationSec: number | null; width: number | null; height: number | null }>` (validates ≤ 100 MB & allowed MIME, extracts 0.5 s poster frame with `null` fallback)
  - `uploadBlobWithProgress(url: string, blob: Blob, contentType: string, onProgress: (pct: number) => void): Promise<void>`

- [ ] **Step 1: Write failing tests in `src/lib/offline-store.test.ts` and `src/lib/media-client.test.ts`**

Test round-trip persistence in `offline-store` (including fallback when `indexedDB` is unavailable) and `validateClientFile` / `computeScaledDimensions` (max 1920 px preserving aspect ratio, rejecting >100 MB video and unsupported types).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/offline-store.test.ts src/lib/media-client.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `public/sw.js`, `src/lib/offline-store.ts`, and `src/lib/media-client.ts`**

Keep `computeScaledDimensions(width, height, maxEdge)` and `validateClientMediaFile(file)` exported as pure helpers for crisp unit testing.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/offline-store.test.ts src/lib/media-client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/sw.js src/lib/offline-store.ts src/lib/offline-store.test.ts src/lib/media-client.ts src/lib/media-client.test.ts
git commit -m "feat(pwa): add Service Worker photo cache, IndexedDB offline store, and media prep"
```

---

### Task 8: Interactive 3D Globe Component (`GloboInteractivo`)

**Files:**
- Create: `src/app/marco/components/GloboInteractivo.tsx`
- Test: `src/app/marco/components/GloboInteractivo.test.tsx`

**Interfaces:**
- Consumes: `clusterMemoriesForGlobe`, `haversineKm` from `src/lib/globe-logic.ts`; `MemoryRecord`, `FrameSettingsRecord` from `src/db/repository.ts`
- Produces:
  - `GloboInteractivo({ memories, settings, r2PublicUrl, onSelectMemory, onClose })`
  - Pure helper `findNearestPin(x: number, y: number, projectedPins: ProjectedPin[], hitRadiusPx?: number): GlobePin | null` (generous `36 px` touch hit radius)

- [ ] **Step 1: Write failing test in `src/app/marco/components/GloboInteractivo.test.tsx`**

Test:
- `findNearestPin` picks closest visible pin within 36 px and ignores occluded backside pins.
- Rendering `GloboInteractivo` lists destination chips with memory counts (e.g. `"Cracovia (2)"`, `"Praga (1)"`), and clicking a destination chip opens that place's memory drawer displaying distance in km from `homeCity` and calling `onSelectMemory` when a memory card is tapped.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/marco/components/GloboInteractivo.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `src/app/marco/components/GloboInteractivo.tsx`**

- Use `d3-geo` (`geoOrthographic`, `geoPath`, `geoGraticule10`, `geoInterpolate`) + `topojson-client` + `world-atlas/countries-110m.json` on a high-DPI 2D `<canvas>` (zero WebGL, 100% offline).
- Warm paper-atlas styling: deep slate-warm ocean `#1D252C`, soft sand/sage land `#D9CEBC` with `#B8AA95` borders, fine graticule lines, golden `"Casa"` marker (`homeLat`/`homeLon`) with dashed great-circle arcs to terracotta glowing pins (`#C8636B`) showing memory count badges.
- Touch/pointer interactions: single-finger drag rotation with smooth inertia, pinch-to-zoom + large `56 px` `+` / `−` / `Europa` buttons, bottom/side destination chip strip that smoothly animates globe rotation to the chosen city and opens the place drawer (photos, videos, notes + distance from home).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/marco/components/GloboInteractivo.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/marco/components/GloboInteractivo.tsx src/app/marco/components/GloboInteractivo.test.tsx
git commit -m "feat(marco): add offline 2D-canvas interactive 3D globe with place memories"
```

---

### Task 9: Frame View (`/marco`) — Clean Slideshow, Cumulative Gift Queue, Captions, Swipe-Up Menu, Gallery & Night Mode

**Files:**
- Create: `src/app/marco/page.tsx`, `src/app/marco/MarcoClient.tsx`
- Create: `src/app/marco/components/ErrorBoundary.tsx`, `CartaEstreno.tsx`, `RegaloPendiente.tsx`, `VisorCuadro.tsx`, `PostalCuentaAtras.tsx`, `ControlesMarco.tsx`, `GaleriaMarco.tsx`, `ModoNoche.tsx`
- Test: `src/app/marco/MarcoClient.test.tsx`

**Interfaces:**
- Consumes: `resolveFrameMode`, `buildSlideshowDeck`, `calculateDaysUntilReturn`, `GloboInteractivo`, `offline-store`, `/api/frame/*`, `${NEXT_PUBLIC_R2_PUBLIC_URL}/sync/version.json`
- Produces: Complete kiosk `/marco` experience matching Spec §5.1 verbatim

- [ ] **Step 1: Write failing tests in `src/app/marco/MarcoClient.test.tsx`**

Test:
1. First open (`welcomeOpenedAt === null`) renders Christmas envelope (`CartaEstreno`); opening calls `POST /api/frame/welcome-open`.
2. When `unreadQueue` has 2 memories, renders wrapped gift screen with `"${senderName} os ha mandado algo"` and `"2 recuerdos nuevos por abrir"`; clicking opens gift #1 (FIFO), clicking `"Abrir siguiente (queda 1)"` calls `POST /api/frame/seen` and advances to gift #2 without returning to slideshow until all are confirmed (Review Focus #2).
3. Idle state renders clean `VisorCuadro` with no visible menu buttons; photo captions render as direct text in the bottom-right corner over a soft dark gradient (no paper card); `swipe up` (≥ 60 px) opens `ControlesMarco` with ❤️, 🌍 Mapa, 🖼️ Galería, ✉️ Carta (replayable), and 📌 Fijar.
4. Single tap on a photo shows subtle 2.5 s hint `"Desliza hacia arriba para abrir el menú"` without opening the menu.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/marco/MarcoClient.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `/marco` page, `MarcoClient.tsx`, and all frame components**

- Register `/sw.js` on mount; load initial state from `IndexedDB` immediately for instant offline boot, then sync with `/api/frame/state`.
- Poll `${NEXT_PUBLIC_R2_PUBLIC_URL}/sync/version.json?t=...` every 25 s during active hours (with exponential backoff 25 s → 60 s → 2 m → 5 m on offline/network errors); only call `/api/frame/state` when `version` changes.
- `VisorCuadro`: portrait photos get blurred/darkened duplicate backdrop; captions/locations render directly in the bottom-right corner (`text-right text-[#FBF6EE]`) over a soft dark radial corner vignette; videos auto-loop muted in idle with corner audio badge and restart with full audio on tap (skipping smoothly if offline and uncached).
- `RegaloPendiente`: illustrated warm wrapped gift + ribbon + `"${senderName} os ha mandado algo"` tag; videos open with sound directly; mandatory bottom CTA `"Abrir siguiente (quedan X)"` / `"¡Todo visto! Volver al marco"`.
- `ControlesMarco`: opened via `swipe up` ≥ 60 px, closed on `swipe down`, backdrop tap, or 12 s idle; header shows return countdown + `/api/frame/weather`; includes replayable **✉️ Carta** button and **❤️ Te echo de menos** heart animation.
- `ErrorBoundary`: catches runtime errors and schedules `window.location.reload()` in 10 s.
- Unpaired state (when `/api/frame/state` returns 401): friendly *"Marco sin vincular"* screen with manual pairing code form (`POST /api/auth/pair`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/app/marco/MarcoClient.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/marco/
git commit -m "feat(marco): implement clean kiosk frame, gift queue, swipe-up menu, gallery, and night mode"
```

---

### Task 10: Sender Mobile PWA (`/enviar`), 4-Step Onboarding Wizard, Open-Source README & Full Verification

**Files:**
- Create: `src/app/enviar/login/page.tsx`, `src/app/enviar/page.tsx`, `src/app/enviar/EnviarClient.tsx`
- Create: `src/app/enviar/components/OnboardingCuestionario.tsx`, `FormularioMedia.tsx`, `FormularioNota.tsx`, `SelectorUbicacion.tsx`, `PanelMarco.tsx`, `HistorialRecuerdos.tsx`
- Modify: `README.md` (complete Open-Source setup guide: Vercel + Neon + Cloudflare R2 + CORS + VAPID + Lenovo Tab M10 3rd Gen + Fully Kiosk Browser)
- Test: `src/app/enviar/EnviarClient.test.tsx`

**Interfaces:**
- Consumes: `preparePhotoForUpload`, `prepareVideoForUpload`, `uploadBlobWithProgress`, `getRecentLocations`, `isNightTime`, `/api/sender/*`, `/api/auth/login`
- Produces: Complete mobile-first `/enviar` PWA and Open-Source documentation

- [ ] **Step 1: Write failing test in `src/app/enviar/EnviarClient.test.tsx`**

Test:
- Renders 3 bottom tabs (`Subir`, `Nota`, `Marco`).
- `FormularioNota` defaults `forMorning` checkbox to `true` when current Madrid time is inside night hours (`23:00`–`08:00`) and submits `POST /api/sender/memories`.
- `SelectorUbicacion` displays recent location chips and queries `/api/sender/geocode` on typing.
- `PanelMarco` allows updating `senderName`, `returnDate`, `erasmusCity`, `homeCity`, and resetting the welcome letter (`resetWelcome: true`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/enviar/EnviarClient.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `/enviar/login`, `/enviar`, all sender components, and update `README.md`**

- `FormularioMedia`: native file picker (`image/*,video/*`), preview, caption (≤ 280), `SelectorUbicacion`, progress bar during direct R2 upload, error recovery preserving form state.
- `FormularioNota`: warm postcard editor (≤ 600), optional `SelectorUbicacion`, *"Mostrar al despertar"* toggle.
- `PanelMarco` + `HistorialRecuerdos`: frame online badge (`lastSeenFrameAt`), welcome-opened status, recent ❤️ reactions, chronological memory list with `Visto` / `Pendiente` badge + inline caption/location edit + pin + delete with confirmation, settings form (including `senderName` & `recipientLabel` for open-source personalization), *"Reiniciar carta de estreno"*, and Web Push subscription toggle (`Notification.requestPermission()` + `pushManager.subscribe`).
- `README.md`: clean open-source documentation in Spanish (with quick English summary), architecture diagram, `.env` guide, R2 CORS JSON snippet, Neon migration command (`npx drizzle-kit push`), and Lenovo Tab M10 3rd Gen + Fully Kiosk Browser guide.

- [ ] **Step 4: Run full test suite, typecheck, lint, and production build**

Run: `npx vitest run && npx tsc --noEmit && npm run lint && npm run build`
Expected: All unit/component/API tests PASS, 0 TypeScript errors, 0 ESLint errors, Next.js production build succeeds cleanly.

- [ ] **Step 5: Commit**

```bash
git add src/app/enviar/ README.md
git commit -m "feat(enviar): implement mobile sender PWA and open-source self-host README"
```
