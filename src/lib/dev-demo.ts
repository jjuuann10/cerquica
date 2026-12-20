import { createInMemoryRepository, type CerquicaRepository } from "@/db/repository";
import { DEFAULT_FRAME_ID } from "@/db/schema";
import {
  IMMUTABLE_CACHE_CONTROL,
  R2RangeNotSatisfiableError,
  type R2Service,
  syncKeyForFrame,
  validateUploadRequest,
} from "./r2";

interface StoredObject {
  body: Buffer;
  contentType: string;
  cacheControl: string;
}

interface DevDemoStore {
  repo: CerquicaRepository;
  r2: R2Service;
  objects: Map<string, StoredObject>;
}

const globalForDemo = globalThis as unknown as { __cerquicaDevDemo?: DevDemoStore };

function makeSampleSvg(title: string, subtitle: string, bg1: string, bg2: string, w: number, h: number): Buffer {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <circle cx="${Math.round(w * 0.72)}" cy="${Math.round(h * 0.28)}" r="${Math.round(Math.min(w, h) * 0.16)}" fill="rgba(251,246,238,0.18)"/>
    <path d="M0 ${Math.round(h * 0.72)} Q ${Math.round(w * 0.25)} ${Math.round(h * 0.52)} ${Math.round(w * 0.55)} ${Math.round(h * 0.68)} T ${w} ${Math.round(h * 0.6)} L ${w} ${h} L 0 ${h} Z" fill="rgba(22,18,17,0.34)"/>
    <text x="${Math.round(w * 0.5)}" y="${Math.round(h * 0.48)}" text-anchor="middle" fill="#FBF6EE" font-family="Georgia, serif" font-style="italic" font-size="${Math.round(Math.min(w, h) * 0.08)}">${title}</text>
    <text x="${Math.round(w * 0.5)}" y="${Math.round(h * 0.56)}" text-anchor="middle" fill="rgba(251,246,238,0.8)" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) * 0.032)}">${subtitle}</text>
  </svg>`;
  return Buffer.from(svg, "utf8");
}

export function isLocalDemoEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.CERQUICA_LOCAL_DEMO === "1";
}

export function resetDevDemoStore(): void {
  globalForDemo.__cerquicaDevDemo = undefined;
}

export function getDevDemoStore(): DevDemoStore {
  if (globalForDemo.__cerquicaDevDemo) {
    return globalForDemo.__cerquicaDevDemo;
  }

  const objects = new Map<string, StoredObject>();
  const repo = createInMemoryRepository();

  // Seed sample images & initial demo state (strictly local preview, never committed to DB)
  objects.set("media/demo-krakow.svg", {
    body: makeSampleSvg("Cracovia", "Atardecer en la Plaza del Mercado", "#3E2F4A", "#C8636B", 1600, 1000),
    contentType: "image/svg+xml",
    cacheControl: IMMUTABLE_CACHE_CONTROL,
  });
  objects.set("media/demo-prague.svg", {
    body: makeSampleSvg("Praga", "Puente de Carlos al amanecer", "#1E3A5F", "#D4A359", 1000, 1500),
    contentType: "image/svg+xml",
    cacheControl: IMMUTABLE_CACHE_CONTROL,
  });
  objects.set("media/demo-vienna.svg", {
    body: makeSampleSvg("Viena", "Mercadillo de Navidad", "#2D4238", "#B86B4B", 1600, 1000),
    contentType: "image/svg+xml",
    cacheControl: IMMUTABLE_CACHE_CONTROL,
  });

  const baseUrl = (process.env.NEXT_PUBLIC_R2_PUBLIC_URL || "http://localhost:3000/api/dev-r2").replace(/\/+$/, "");

  const r2: R2Service = {
    async createPresignedUpload(input) {
      const check = validateUploadRequest(input);
      if (!check.ok) throw new Error(check.error);
      const id = crypto.randomUUID();
      const key = `media/${id}.${check.ext}`;
      const thumbKey = input.includeThumb ? `thumbs/${id}.jpg` : undefined;
      return {
        uploadUrl: `${baseUrl}/${key}`,
        key,
        cacheControl: IMMUTABLE_CACHE_CONTROL,
        ...(thumbKey ? { thumbUploadUrl: `${baseUrl}/${thumbKey}`, thumbKey } : {}),
      };
    },
    async createPresignedReadUrl(key) {
      return `/api/dev-r2/${key}`;
    },
    async getObject(key, options) {
      const stored = objects.get(key);
      if (!stored) return null;
      const total = stored.body.byteLength;
      if (options?.range) {
        const m = /^bytes=(\d+)-(\d*)$/i.exec(options.range.trim());
        if (m) {
          const start = Number(m[1]);
          const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
          if (start >= total || start > end) {
            throw new R2RangeNotSatisfiableError();
          }
          const slice = stored.body.subarray(start, end + 1);
          return {
            body: new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array(slice));
                controller.close();
              },
            }),
            contentType: stored.contentType,
            contentLength: slice.byteLength,
            contentRange: `bytes ${start}-${end}/${total}`,
            status: 206,
          };
        }
      }
      return {
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(stored.body));
            controller.close();
          },
        }),
        contentType: stored.contentType,
        contentLength: total,
        status: 200,
      };
    },
    async getObjectBuffer(key) {
      const stored = objects.get(key);
      return stored ? new Uint8Array(stored.body) : null;
    },
    async putObject(key, body, contentType, cacheControl = IMMUTABLE_CACHE_CONTROL) {
      objects.set(key, {
        body: Buffer.from(body),
        contentType,
        cacheControl,
      });
    },
    async readSyncVersion(frameId) {
      const obj =
        (frameId ? objects.get(syncKeyForFrame(frameId)) : undefined) ??
        (frameId === DEFAULT_FRAME_ID || !frameId ? objects.get("sync/version.json") : undefined);
      if (!obj) return null;
      try {
        return JSON.parse(obj.body.toString("utf8"));
      } catch {
        return null;
      }
    },
    async publishSyncVersion(payload, frameId) {
      const stored: StoredObject = {
        body: Buffer.from(JSON.stringify(payload), "utf8"),
        contentType: "application/json",
        cacheControl: "no-store",
      };
      objects.set(syncKeyForFrame(frameId), stored);
      if (frameId === DEFAULT_FRAME_ID || !frameId) {
        objects.set("sync/version.json", stored);
      }
    },
    async deleteKeys(keys) {
      for (const k of keys) objects.delete(k);
    },
    async listObjects() {
      return Array.from(objects.entries()).map(([key, obj]) => ({
        key,
        sizeBytes: obj.body.byteLength,
        lastModified: new Date().toISOString(),
      }));
    },
  };

  // Seed async on initialization (generic defaults; optional personal preview overrides via gitignored .env.local)
  void (async () => {
    const demoSender = process.env.DEMO_SENDER_NAME?.trim() || "Alex";
    const demoFamily = process.env.DEMO_FAMILY_MEMBERS
      ? process.env.DEMO_FAMILY_MEMBERS.split(",").map((s) => s.trim()).filter(Boolean)
      : ["Mamá", "Papá"];
    const demoHomeCity = process.env.DEMO_HOME_CITY?.trim() || "Madrid";

    await repo.updateSettings(
      {
        senderName: demoSender,
        recipientLabel: "casa",
        familyMembers: demoFamily,
        setupCompleted: false,
        erasmusCity: "Cracovia",
        erasmusLat: 50.0647,
        erasmusLon: 19.945,
        homeCity: demoHomeCity,
        homeLat: 40.4168,
        homeLon: -3.7038,
        returnDate: "2027-06-25",
        nightStart: "04:00",
        nightEnd: "04:01",
        welcomeLetter:
          "¡Feliz Navidad, familia! A partir de hoy, este marco es vuestra ventana a mi Erasmus. Cada foto, vídeo y mensaje que os mande aparecerá aquí para que me sintáis un poco más cerquica.",
      },
      { bumpSync: false }
    );

    const m1 = await repo.createMemory({
      type: "photo",
      caption: "Primera tarde nevada por el centro",
      location: "Cracovia",
      locationLat: 50.0647,
      locationLon: 19.945,
      mediaKey: "media/demo-krakow.svg",
      thumbKey: "media/demo-krakow.svg",
      mimeType: "image/svg+xml",
      width: 1600,
      height: 1000,
      sizeBytes: objects.get("media/demo-krakow.svg")?.body.byteLength ?? null,
    });
    await repo.markMemorySeen(m1.memory.id);

    const m2 = await repo.createMemory({
      type: "photo",
      caption: "Escapada de fin de semana, ¡qué frío hacía!",
      location: "Praga",
      locationLat: 50.0755,
      locationLon: 14.4378,
      mediaKey: "media/demo-prague.svg",
      thumbKey: "media/demo-prague.svg",
      mimeType: "image/svg+xml",
      width: 1000,
      height: 1500,
      sizeBytes: objects.get("media/demo-prague.svg")?.body.byteLength ?? null,
    });
    await repo.markMemorySeen(m2.memory.id);

    const m3 = await repo.createMemory({
      type: "note",
      caption: "Os echo muchísimo de menos hoy, sobre todo la comida de casa. ¡Un abrazo enorme a los cuatro!",
      location: "Cracovia",
      locationLat: 50.0647,
      locationLon: 19.945,
    });
    await repo.markMemorySeen(m3.memory.id);

    // One unseen gift so you can test the cumulative gift screen right after opening the letter!
    const m4 = await repo.createMemory({
      type: "photo",
      caption: "Mirad qué bonito está el mercadillo navideño",
      location: "Viena",
      locationLat: 48.2082,
      locationLon: 16.3738,
      mediaKey: "media/demo-vienna.svg",
      thumbKey: "media/demo-vienna.svg",
      mimeType: "image/svg+xml",
      width: 1600,
      height: 1000,
      sizeBytes: objects.get("media/demo-vienna.svg")?.body.byteLength ?? null,
    });

    await r2.publishSyncVersion(
      {
        version: m4.syncVersion,
        latestMemoryId: m4.memory.id,
        updatedAt: new Date().toISOString(),
      },
      DEFAULT_FRAME_ID
    );
  })();

  globalForDemo.__cerquicaDevDemo = { repo, r2, objects };
  return globalForDemo.__cerquicaDevDemo;
}
