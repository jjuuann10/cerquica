import { createDb } from "@/db";
import { createDbRepository, type CerquicaRepository } from "@/db/repository";
import { getDevDemoStore, isLocalDemoEnabled } from "./dev-demo";
import { getServerEnv } from "./env";
import {
  createR2Service,
  type CustomR2Config,
  type R2Service,
  verifyR2Connection,
} from "./r2";
import { geocodeCity, type GeocodeResult } from "./weather";

export interface RuntimeServices {
  repo: CerquicaRepository;
  r2: R2Service;
  geocode: (query: string) => Promise<GeocodeResult[]>;
  verifyCustomR2: (config: CustomR2Config) => Promise<{ ok: true } | { ok: false; error: string }>;
}

let cachedRuntime: RuntimeServices | null = null;
let testOverride: Partial<RuntimeServices> | null = null;

export function setRuntimeForTests(override: Partial<RuntimeServices>): void {
  testOverride = override;
}

export function resetRuntimeForTests(): void {
  testOverride = null;
}

export function getRuntime(): RuntimeServices {
  if (testOverride?.repo && testOverride?.r2) {
    return {
      repo: testOverride.repo,
      r2: testOverride.r2,
      geocode: testOverride.geocode ?? geocodeCity,
      verifyCustomR2: testOverride.verifyCustomR2 ?? verifyR2Connection,
    };
  }
  if (isLocalDemoEnabled()) {
    const demo = getDevDemoStore();
    return {
      repo: testOverride?.repo ?? demo.repo,
      r2: testOverride?.r2 ?? demo.r2,
      geocode: testOverride?.geocode ?? geocodeCity,
      verifyCustomR2: testOverride?.verifyCustomR2 ?? (async () => ({ ok: true })),
    };
  }
  if (!cachedRuntime) {
    const env = getServerEnv();
    const db = createDb(env.DATABASE_URL);
    cachedRuntime = {
      repo: createDbRepository(db),
      r2: createR2Service(env),
      geocode: geocodeCity,
      verifyCustomR2: verifyR2Connection,
    };
  }
  return {
    repo: testOverride?.repo ?? cachedRuntime.repo,
    r2: testOverride?.r2 ?? cachedRuntime.r2,
    geocode: testOverride?.geocode ?? cachedRuntime.geocode,
    verifyCustomR2: testOverride?.verifyCustomR2 ?? cachedRuntime.verifyCustomR2,
  };
}

export async function publishSyncBestEffort(
  r2: R2Service,
  version: number,
  latestMemoryId: string | null,
  options?: { frameId?: string; reloadNonce?: number }
): Promise<void> {
  try {
    await r2.publishSyncVersion(
      {
        version,
        latestMemoryId,
        updatedAt: new Date().toISOString(),
        ...(options?.reloadNonce !== undefined ? { reloadNonce: options.reloadNonce } : {}),
      },
      options?.frameId
    );
  } catch (err) {
    console.warn("[cerquica] Failed to publish sync/version.json to R2:", err);
  }
}
