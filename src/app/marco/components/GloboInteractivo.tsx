"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule, geoInterpolate, geoOrthographic, geoPath } from "d3-geo";
import { Compass, Film, FileText, MapPin, Minus, Plus, X } from "lucide-react";
import { CerquicaIsotipo, CerquicaWordmark } from "@/components/CerquicaBrand";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import countriesAtlas from "world-atlas/countries-110m.json";
import type { FrameSettingsRecord, MemoryRecord } from "@/db/repository";
import { clusterMemoriesForGlobe, haversineKm, type GlobePin } from "@/lib/globe-logic";

export interface ProjectedPin {
  pin: GlobePin;
  x: number;
  y: number;
  visible: boolean;
}

export function findNearestPin(
  x: number,
  y: number,
  projectedPins: ProjectedPin[],
  hitRadiusPx = 36
): GlobePin | null {
  let best: GlobePin | null = null;
  let bestDist = hitRadiusPx;
  for (const item of projectedPins) {
    if (!item.visible) continue;
    const d = Math.hypot(item.x - x, item.y - y);
    if (d <= bestDist) {
      bestDist = d;
      best = item.pin;
    }
  }
  return best;
}

interface GloboInteractivoProps {
  memories: MemoryRecord[];
  settings: FrameSettingsRecord;
  r2PublicUrl: string;
  onSelectMemory: (memoryId: string) => void;
  onClose: () => void;
}

type CountriesFeatureCollection = ReturnType<typeof feature>;
type ArcMultiLineString = { type: "MultiLineString"; coordinates: [number, number][][] };

const EUROPE_CENTER: [number, number] = [-14, -48];
export const MIN_GLOBE_ZOOM = 0.85;
export const MAX_GLOBE_ZOOM = 40;
export const HIGH_DETAIL_ZOOM_THRESHOLD = 2.5;
const PRELOAD_DETAIL_ZOOM_THRESHOLD = 2.0;
const ZOOM_BUTTON_STEP = 1.55;
const SETTLE_DELAY_MS = 120;
const MAX_INTERACTIVE_DPR = 1.5;
const MAX_SETTLED_DPR = 1.75;
const VELOCITY_EPSILON = 0.015;
const INERTIA_DECAY = 0.91;
const MAX_INERTIA_SPEED = 4;
const LABEL_FONT = "700 13px var(--font-plus-jakarta), sans-serif";
const PIN_COUNT_FONT = "700 11px var(--font-plus-jakarta), sans-serif";

export function clampGlobeZoom(value: number): number {
  if (!Number.isFinite(value)) return 1.5;
  return Math.max(MIN_GLOBE_ZOOM, Math.min(MAX_GLOBE_ZOOM, value));
}

export function selectGlobeDetailLevel(
  zoom: number,
  isSettled: boolean,
  hasDetailedGeo: boolean
): "110m" | "50m" {
  if (hasDetailedGeo && isSettled && zoom >= HIGH_DETAIL_ZOOM_THRESHOLD) {
    return "50m";
  }
  return "110m";
}

export function computeEffectiveDpr(devicePixelRatio: number, isSettled: boolean): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(safeDpr, isSettled ? MAX_SETTLED_DPR : MAX_INTERACTIVE_DPR);
}

// Pre-extract lightweight 110m countries & 20° graticule once at module level
const COUNTRIES_110M_GEO: CountriesFeatureCollection = (() => {
  const topo = countriesAtlas as unknown as Topology<{ countries: GeometryCollection }>;
  return feature(topo, topo.objects.countries);
})();

const LIGHT_GRATICULE = geoGraticule().step([20, 20])();

let cachedCountries50mGeo: CountriesFeatureCollection | null = null;
let countries50mPromise: Promise<CountriesFeatureCollection | null> | null = null;

function loadCountries50mGeo(): Promise<CountriesFeatureCollection | null> {
  if (cachedCountries50mGeo) return Promise.resolve(cachedCountries50mGeo);
  if (!countries50mPromise) {
    countries50mPromise = import("world-atlas/countries-50m.json")
      .then((mod) => {
        const topo = (mod.default ?? mod) as unknown as Topology<{ countries: GeometryCollection }>;
        cachedCountries50mGeo = feature(topo, topo.objects.countries);
        return cachedCountries50mGeo;
      })
      .catch(() => null);
  }
  return countries50mPromise;
}

function drawLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  options: { fill: string; border: string; textColor: string },
  widthCache: Map<string, number>
) {
  ctx.font = LABEL_FONT;
  let textWidth = widthCache.get(text);
  if (textWidth === undefined) {
    textWidth = Math.ceil(ctx.measureText(text).width);
    widthCache.set(text, textWidth);
  }
  const padX = 9;
  const boxH = 22;
  const boxW = textWidth + padX * 2;
  const x = cx - boxW / 2;
  const y = cy - boxH / 2;
  const r = boxH / 2;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + boxW - r, y);
  ctx.arcTo(x + boxW, y, x + boxW, y + r, r);
  ctx.arcTo(x + boxW, y + boxH, x + boxW - r, y + boxH, r);
  ctx.lineTo(x + r, y + boxH);
  ctx.arcTo(x, y + boxH, x, y + r, r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();

  ctx.fillStyle = options.fill;
  ctx.fill();
  ctx.strokeStyle = options.border;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = options.textColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + 0.5);
}

export function GloboInteractivo({
  memories,
  settings,
  r2PublicUrl,
  onSelectMemory,
  onClose,
}: GloboInteractivoProps) {
  const pins = useMemo(() => clusterMemoriesForGlobe(memories, 15), [memories]);

  // Precompute all great-circle home arcs once in a single MultiLineString instead of per-frame geoInterpolate
  const homeArcsGeo = useMemo<ArcMultiLineString | null>(() => {
    if (settings.homeLat === null || settings.homeLon === null || pins.length === 0) return null;
    const homeCoord: [number, number] = [settings.homeLon, settings.homeLat];
    const coordinates = pins.map((pin) => {
      const interp = geoInterpolate(homeCoord, [pin.lon, pin.lat]);
      const coords: [number, number][] = [];
      for (let t = 0; t <= 24; t++) coords.push(interp(t / 24));
      return coords;
    });
    return { type: "MultiLineString", coordinates };
  }, [pins, settings.homeLat, settings.homeLon]);

  const initialRotation = useMemo<[number, number]>(() => {
    if (pins[0]) return [-pins[0].lon, -pins[0].lat];
    if (settings.erasmusLon !== null && settings.erasmusLat !== null) {
      return [-settings.erasmusLon, -settings.erasmusLat];
    }
    return EUROPE_CENTER;
  }, [pins, settings.erasmusLat, settings.erasmusLon]);

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [zoomFactor, setZoomFactor] = useState<number>(1.5);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomBadgeRef = useRef<HTMLSpanElement | null>(null);

  const mountedRef = useRef<boolean>(true);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 640, height: 480 });
  const detailedCountriesGeoRef = useRef<CountriesFeatureCollection | null>(cachedCountries50mGeo);
  const pinsRef = useRef<GlobePin[]>(pins);
  const homeArcsGeoRef = useRef<ArcMultiLineString | null>(homeArcsGeo);
  const selectedPinIdRef = useRef<string | null>(selectedPinId);
  const homeInfoRef = useRef<{
    homeLat: number | null;
    homeLon: number | null;
    homeLabel: string;
  }>({
    homeLat: settings.homeLat,
    homeLon: settings.homeLon,
    homeLabel: settings.homeCity || settings.recipientLabel || "Casa",
  });

  const rotationRef = useRef<[number, number]>(initialRotation);
  const targetRotationRef = useRef<[number, number] | null>(null);
  const velocityRef = useRef<[number, number]>([0, 0]);
  const zoomRef = useRef<number>(1.5);
  const targetZoomRef = useRef<number | null>(null);
  const isSettledRef = useRef<boolean>(true);
  const syncZoomOnSettleRef = useRef<boolean>(false);
  const rafIdRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  const projectionRef = useRef<ReturnType<typeof geoOrthographic> | null>(null);
  const pathRef = useRef<ReturnType<typeof geoPath> | null>(null);
  const pathCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const gradientCacheRef = useRef<{
    key: string;
    oceanGrad: CanvasGradient;
    haloGrad: CanvasGradient | null;
  } | null>(null);
  const labelWidthCacheRef = useRef<Map<string, number>>(new Map());

  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastMoveTimeRef = useRef<number>(0);
  const projectedPinsRef = useRef<ProjectedPin[]>([]);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, lastX: 0, lastY: 0 });
  const pinchDistRef = useRef<number | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());

  const isActivelyMoving = useCallback(() => {
    const [vx, vy] = velocityRef.current;
    return (
      dragRef.current.active ||
      pinchDistRef.current !== null ||
      targetZoomRef.current !== null ||
      targetRotationRef.current !== null ||
      Math.abs(vx) > VELOCITY_EPSILON ||
      Math.abs(vy) > VELOCITY_EPSILON
    );
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width, height } = sizeRef.current;
    const settled = isSettledRef.current;
    const dpr = computeEffectiveDpr(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      settled
    );
    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      gradientCacheRef.current = null;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const baseRadius = Math.min(width, height) * 0.44;
    const zoom = zoomRef.current;
    const scale = baseRadius * zoom;
    const cx = width / 2;
    const cy = height / 2;

    const [rotLon, rotLat] = rotationRef.current;
    let projection = projectionRef.current;
    if (!projection) {
      projection = geoOrthographic().clipAngle(90);
      projectionRef.current = projection;
    }
    projection.scale(scale).translate([cx, cy]).rotate([rotLon, rotLat, 0]);

    if (!pathRef.current || pathCtxRef.current !== ctx) {
      pathRef.current = geoPath(projection, ctx);
      pathCtxRef.current = ctx;
    }
    const path = pathRef.current;

    const showHalo = scale < Math.max(width, height) * 1.45;
    const gradKey = `${Math.round(cx)}:${Math.round(cy)}:${Math.round(scale * 10)}:${showHalo ? 1 : 0}`;
    let cachedGrads = gradientCacheRef.current;
    if (!cachedGrads || cachedGrads.key !== gradKey) {
      const oceanGrad = ctx.createRadialGradient(
        cx - scale * 0.28,
        cy - scale * 0.28,
        scale * 0.1,
        cx,
        cy,
        scale
      );
      oceanGrad.addColorStop(0, "#1E4166");
      oceanGrad.addColorStop(0.6, "#102640");
      oceanGrad.addColorStop(1, "#081424");

      let haloGrad: CanvasGradient | null = null;
      if (showHalo) {
        haloGrad = ctx.createRadialGradient(cx, cy, scale * 0.92, cx, cy, scale * 1.13);
        haloGrad.addColorStop(0, "rgba(104, 168, 224, 0.24)");
        haloGrad.addColorStop(1, "rgba(12, 22, 36, 0)");
      }
      cachedGrads = { key: gradKey, oceanGrad, haloGrad };
      gradientCacheRef.current = cachedGrads;
    }

    // Subtle atmosphere halo (skip when deeply zoomed in so mobile GPU doesn't fill giant offscreen circles)
    if (cachedGrads.haloGrad) {
      ctx.fillStyle = cachedGrads.haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.13, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ocean sphere (exact circle for orthographic projection; fast rect fill when viewport is fully inside sphere)
    const fillsViewport = scale > Math.hypot(cx, cy) + 2;
    ctx.fillStyle = cachedGrads.oceanGrad;
    if (fillsViewport) {
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(147, 197, 253, 0.34)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Light 20° graticule
    ctx.beginPath();
    path(LIGHT_GRATICULE);
    ctx.strokeStyle = "rgba(148, 197, 255, 0.11)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Adaptive LOD: fast 110m during motion or low zoom; crisp 50m once settled at >= 2.5x zoom
    const detailLevel = selectGlobeDetailLevel(zoom, settled, detailedCountriesGeoRef.current !== null);
    const countriesGeo =
      detailLevel === "50m" && detailedCountriesGeoRef.current
        ? detailedCountriesGeoRef.current
        : COUNTRIES_110M_GEO;

    ctx.beginPath();
    path(countriesGeo as never);
    ctx.fillStyle = "#2D5144";
    ctx.fill();
    ctx.strokeStyle = "#6EA28F";
    ctx.lineWidth = 0.9;
    ctx.stroke();

    const centerGeo: [number, number] = [-rotLon, -rotLat];
    const offscreenMargin = 80;
    const widthCache = labelWidthCacheRef.current;

    // Precomputed great-circle dashed arcs from home to visited places
    const arcsGeo = homeArcsGeoRef.current;
    if (arcsGeo) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(242, 197, 109, 0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      path(arcsGeo);
      ctx.stroke();
      ctx.restore();
    }

    // Golden home marker
    const { homeLat, homeLon, homeLabel } = homeInfoRef.current;
    if (homeLat !== null && homeLon !== null) {
      const homeCoord: [number, number] = [homeLon, homeLat];
      if (geoDistance(homeCoord, centerGeo) < Math.PI / 2) {
        const hp = projection(homeCoord);
        if (
          hp &&
          hp[0] >= -offscreenMargin &&
          hp[0] <= width + offscreenMargin &&
          hp[1] >= -offscreenMargin &&
          hp[1] <= height + offscreenMargin
        ) {
          ctx.beginPath();
          ctx.arc(hp[0], hp[1], 11, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(232, 184, 90, 0.32)";
          ctx.fill();

          ctx.beginPath();
          ctx.arc(hp[0], hp[1], 7.5, 0, Math.PI * 2);
          ctx.fillStyle = "#E8B85A";
          ctx.fill();
          ctx.strokeStyle = "#FFFDF8";
          ctx.lineWidth = 2.2;
          ctx.stroke();

          drawLabelPill(
            ctx,
            homeLabel,
            hp[0],
            hp[1] - 22,
            {
              fill: "rgba(9, 18, 30, 0.92)",
              border: "rgba(232, 184, 90, 0.8)",
              textColor: "#FDE6B0",
            },
            widthCache
          );
        }
      }
    }

    // Visited destination pins
    const currentPins = pinsRef.current;
    const activePinId = selectedPinIdRef.current;
    const projected: ProjectedPin[] = [];
    for (const pin of currentPins) {
      const coord: [number, number] = [pin.lon, pin.lat];
      const visible = geoDistance(coord, centerGeo) < Math.PI / 2;
      const xy = visible ? projection(coord) : null;
      if (!xy) {
        projected.push({ pin, x: -999, y: -999, visible: false });
        continue;
      }

      projected.push({ pin, x: xy[0], y: xy[1], visible: true });

      if (
        xy[0] < -offscreenMargin ||
        xy[0] > width + offscreenMargin ||
        xy[1] < -offscreenMargin ||
        xy[1] > height + offscreenMargin
      ) {
        continue;
      }

      const isSelected = pin.id === activePinId;
      const radius = isSelected ? 13.5 : 10.5;

      // Soft outer glow
      ctx.beginPath();
      ctx.arc(xy[0], xy[1], radius + 7, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "rgba(242, 107, 118, 0.48)" : "rgba(224, 93, 104, 0.30)";
      ctx.fill();

      // Core pin
      ctx.beginPath();
      ctx.arc(xy[0], xy[1], radius, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "#F26B76" : "#E05D68";
      ctx.fill();
      ctx.strokeStyle = "#FFFDF8";
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Count inside pin
      ctx.font = PIN_COUNT_FONT;
      ctx.fillStyle = "#FFFDF8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(pin.count), xy[0], xy[1] + 0.5);

      // High-contrast city label pill beneath pin
      drawLabelPill(
        ctx,
        pin.name,
        xy[0],
        xy[1] + radius + 17,
        {
          fill: "rgba(10, 17, 28, 0.92)",
          border: isSelected ? "rgba(242, 197, 109, 0.9)" : "rgba(251, 246, 238, 0.38)",
          textColor: "#FFFDF8",
        },
        widthCache
      );
    }

    projectedPinsRef.current = projected;
    ctx.restore();
  }, []);

  const requestRenderRef = useRef<() => void>(() => {});

  const scheduleSettle = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      if (!mountedRef.current || isActivelyMoving()) return;
      if (syncZoomOnSettleRef.current) {
        syncZoomOnSettleRef.current = false;
        setZoomFactor(zoomRef.current);
      }
      if (!isSettledRef.current) {
        isSettledRef.current = true;
        requestRenderRef.current();
      }
    }, SETTLE_DELAY_MS);
  }, [isActivelyMoving]);

  const markMotionStart = useCallback(() => {
    isSettledRef.current = false;
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const requestRender = useCallback(() => {
    if (rafIdRef.current !== null) return;
    const tick = () => {
      rafIdRef.current = null;
      if (!mountedRef.current) return;

      let needsNextFrame = false;

      if (targetZoomRef.current !== null) {
        const diff = targetZoomRef.current - zoomRef.current;
        if (Math.abs(diff) < 0.015) {
          zoomRef.current = targetZoomRef.current;
          targetZoomRef.current = null;
        } else {
          zoomRef.current = zoomRef.current + diff * 0.18;
          needsNextFrame = true;
        }
      }

      if (targetRotationRef.current) {
        const [curLon, curLat] = rotationRef.current;
        const [tgtLon, tgtLat] = targetRotationRef.current;
        const dLon = ((tgtLon - curLon + 540) % 360) - 180;
        const dLat = tgtLat - curLat;
        const rotSnapThreshold = Math.max(0.03, 0.35 / zoomRef.current);
        if (Math.hypot(dLon, dLat) < rotSnapThreshold) {
          rotationRef.current = [tgtLon, tgtLat];
          targetRotationRef.current = null;
        } else {
          rotationRef.current = [curLon + dLon * 0.14, curLat + dLat * 0.14];
          needsNextFrame = true;
        }
      } else if (!dragRef.current.active && pinchDistRef.current === null) {
        const [vx, vy] = velocityRef.current;
        if (Math.abs(vx) > VELOCITY_EPSILON || Math.abs(vy) > VELOCITY_EPSILON) {
          const [lon, lat] = rotationRef.current;
          rotationRef.current = [lon + vx, Math.max(-85, Math.min(85, lat + vy))];
          const nextVx = vx * INERTIA_DECAY;
          const nextVy = vy * INERTIA_DECAY;
          if (Math.abs(nextVx) <= VELOCITY_EPSILON && Math.abs(nextVy) <= VELOCITY_EPSILON) {
            velocityRef.current = [0, 0];
          } else {
            velocityRef.current = [nextVx, nextVy];
            needsNextFrame = true;
          }
        } else if (vx !== 0 || vy !== 0) {
          velocityRef.current = [0, 0];
        }
      }

      drawFrame();

      if (needsNextFrame) {
        rafIdRef.current = requestAnimationFrame(tick);
      } else if (!isSettledRef.current && !dragRef.current.active && pinchDistRef.current === null) {
        scheduleSettle();
      }
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [drawFrame, scheduleSettle]);

  const ensureDetailedCountries = useCallback(() => {
    if (detailedCountriesGeoRef.current) return;
    void loadCountries50mGeo().then((geo) => {
      if (!mountedRef.current || !geo) return;
      detailedCountriesGeoRef.current = geo;
      if (isSettledRef.current && zoomRef.current >= HIGH_DETAIL_ZOOM_THRESHOLD) {
        requestRender();
      }
    });
  }, [requestRender]);

  // Keep imperative render ref synced without mutating during render
  useEffect(() => {
    requestRenderRef.current = requestRender;
  }, [requestRender]);

  // Initial draw & cleanup on unmount (no infinite idle rAF loop)
  useEffect(() => {
    mountedRef.current = true;
    requestRender();
    return () => {
      mountedRef.current = false;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [requestRender]);

  // Observe container dimensions without per-frame layout reads
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const applySize = (width: number, height: number) => {
      const nextW = width || 640;
      const nextH = height || 480;
      if (sizeRef.current.width !== nextW || sizeRef.current.height !== nextH) {
        sizeRef.current = { width: nextW, height: nextH };
        gradientCacheRef.current = null;
        requestRender();
      }
    };

    applySize(container.clientWidth, container.clientHeight);

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        applySize(
          Math.round(entry.contentRect.width) || container.clientWidth,
          Math.round(entry.contentRect.height) || container.clientHeight
        );
      });
      observer.observe(container);
      return () => observer.disconnect();
    }

    const onResize = () => applySize(container.clientWidth, container.clientHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [requestRender]);

  // Sync dynamic props/state into refs and trigger a single on-demand redraw
  useEffect(() => {
    selectedPinIdRef.current = selectedPinId;
    requestRender();
  }, [selectedPinId, requestRender]);

  useEffect(() => {
    pinsRef.current = pins;
    homeArcsGeoRef.current = homeArcsGeo;
    homeInfoRef.current = {
      homeLat: settings.homeLat,
      homeLon: settings.homeLon,
      homeLabel: settings.homeCity || settings.recipientLabel || "Casa",
    };
    requestRender();
  }, [pins, homeArcsGeo, settings.homeLat, settings.homeLon, settings.homeCity, settings.recipientLabel, requestRender]);

  const animateZoomTo = useCallback(
    (next: number | ((prev: number) => number)) => {
      const base = targetZoomRef.current ?? zoomRef.current;
      const computed = clampGlobeZoom(typeof next === "function" ? next(base) : next);
      targetZoomRef.current = computed;
      syncZoomOnSettleRef.current = false;
      setZoomFactor(computed);
      if (zoomBadgeRef.current) {
        zoomBadgeRef.current.textContent = `${computed.toFixed(1)}×`;
      }
      if (computed >= PRELOAD_DETAIL_ZOOM_THRESHOLD) {
        ensureDetailedCountries();
      }
      markMotionStart();
      requestRender();
    },
    [ensureDetailedCountries, markMotionStart, requestRender]
  );

  const selectedPin = useMemo(
    () => pins.find((p) => p.id === selectedPinId) ?? null,
    [pins, selectedPinId]
  );

  const selectedMemories = useMemo(() => {
    if (!selectedPin) return [];
    const idSet = new Set(selectedPin.memoryIds);
    return memories.filter((m) => idSet.has(m.id));
  }, [memories, selectedPin]);

  const focusPin = useCallback(
    (pin: GlobePin) => {
      setSelectedPinId(pin.id);
      targetRotationRef.current = [-pin.lon, -pin.lat];
      velocityRef.current = [0, 0];
      animateZoomTo((z) => Math.max(z, 3.0));
    },
    [animateZoomTo]
  );

  const focusEurope = useCallback(() => {
    targetRotationRef.current = EUROPE_CENTER;
    velocityRef.current = [0, 0];
    animateZoomTo(2.2);
  }, [animateZoomTo]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.add(e.pointerId);
    if (!e.isPrimary || activePointersRef.current.size > 1) {
      dragRef.current.active = false;
      return;
    }
    targetRotationRef.current = null;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    velocityRef.current = [0, 0];
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || !e.isPrimary || activePointersRef.current.size > 1) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (dx === 0 && dy === 0) return;

    if (Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 6) {
      dragRef.current.moved = true;
    }
    markMotionStart();
    const sensitivity = 0.34 / zoomRef.current;
    const [lon, lat] = rotationRef.current;
    rotationRef.current = [lon + dx * sensitivity, Math.max(-85, Math.min(85, lat - dy * sensitivity))];
    velocityRef.current = [
      Math.max(-MAX_INERTIA_SPEED, Math.min(MAX_INERTIA_SPEED, dx * sensitivity * 0.4)),
      Math.max(-MAX_INERTIA_SPEED, Math.min(MAX_INERTIA_SPEED, -dy * sensitivity * 0.4)),
    ];
    lastMoveTimeRef.current = performance.now();
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    requestRender();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (!e.isPrimary) return;
    const wasTap = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;

    if (wasTap && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = findNearestPin(x, y, projectedPinsRef.current, 40);
      if (hit) {
        lastTapRef.current = null;
        focusPin(hit);
        return;
      }
      // Double-tap on empty globe smoothly zooms in toward that point
      const nowMs = Date.now();
      const prev = lastTapRef.current;
      if (prev && nowMs - prev.time < 320 && Math.hypot(prev.x - x, prev.y - y) < 42) {
        lastTapRef.current = null;
        const inverted = projectionRef.current?.invert?.([x, y]);
        if (inverted && Number.isFinite(inverted[0]) && Number.isFinite(inverted[1])) {
          targetRotationRef.current = [-inverted[0], -Math.max(-85, Math.min(85, inverted[1]))];
          velocityRef.current = [0, 0];
        }
        animateZoomTo((z) => z * 1.7);
      } else {
        lastTapRef.current = { time: nowMs, x, y };
      }
      return;
    }

    // If user paused finger before lifting, stop inertia cleanly instead of drifting
    if (performance.now() - lastMoveTimeRef.current > 80) {
      velocityRef.current = [0, 0];
    }

    const [vx, vy] = velocityRef.current;
    if (Math.abs(vx) > VELOCITY_EPSILON || Math.abs(vy) > VELOCITY_EPSILON) {
      requestRender();
    } else if (!isSettledRef.current) {
      scheduleSettle();
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (!e.isPrimary) return;
    dragRef.current.active = false;
    velocityRef.current = [0, 0];
    if (!isSettledRef.current && pinchDistRef.current === null) {
      scheduleSettle();
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      dragRef.current.active = false;
      targetZoomRef.current = null;
      velocityRef.current = [0, 0];
      lastTapRef.current = null;
      markMotionStart();
      pinchDistRef.current = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      dragRef.current.active = false;
      targetZoomRef.current = null;
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (pinchDistRef.current !== null && pinchDistRef.current > 0) {
        const delta = dist / pinchDistRef.current;
        const nextZoom = clampGlobeZoom(zoomRef.current * delta);
        zoomRef.current = nextZoom;
        if (zoomBadgeRef.current) {
          zoomBadgeRef.current.textContent = `${nextZoom.toFixed(1)}×`;
        }
        if (nextZoom >= PRELOAD_DETAIL_ZOOM_THRESHOLD) {
          ensureDetailedCountries();
        }
        markMotionStart();
        requestRender();
      }
      pinchDistRef.current = dist;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (pinchDistRef.current !== null && e.touches.length < 2) {
      pinchDistRef.current = null;
      syncZoomOnSettleRef.current = false;
      setZoomFactor(zoomRef.current);
      scheduleSettle();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    targetZoomRef.current = null;
    const next = clampGlobeZoom(zoomRef.current * Math.exp(-e.deltaY * 0.0015));
    zoomRef.current = next;
    if (zoomBadgeRef.current) {
      zoomBadgeRef.current.textContent = `${next.toFixed(1)}×`;
    }
    if (next >= PRELOAD_DETAIL_ZOOM_THRESHOLD) {
      ensureDetailedCountries();
    }
    syncZoomOnSettleRef.current = true;
    markMotionStart();
    requestRender();
    scheduleSettle();
  };

  const distanceFromHome =
    selectedPin && settings.homeLat !== null && settings.homeLon !== null
      ? Math.round(haversineKm(settings.homeLat, settings.homeLon, selectedPin.lat, selectedPin.lon))
      : null;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col bg-canvas/98 text-paper backdrop-blur-md"
      role="dialog"
      aria-label="Globo terráqueo interactivo"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-paper/10 px-3.5 py-2 sm:px-6 sm:py-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3.5">
          <CerquicaIsotipo className="h-8 w-8 shrink-0 sm:h-10 sm:w-10" showBackdrop={false} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0">
              <CerquicaWordmark size="md" />
              <span className="truncate font-serif text-base italic text-paper/75 sm:text-xl">
                · Por dónde ha estado {settings.senderName}
              </span>
            </div>
            <p className="hidden text-xs text-paper/60 sm:block">
              Mueve el globo con el dedo, pellizca o haz doble toque para acercar
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar mapa"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-paper/12 bg-paper/10 text-paper transition hover:bg-paper/20 sm:h-14 sm:w-14"
        >
          <X className="h-5 w-5 sm:h-6 sm:w-6" />
        </button>
      </div>

      {/* Main globe + optional side drawer */}
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onWheel={handleWheel}
            className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
          />

          {/* Zoom & Europe controls */}
          <div className="absolute right-3 top-3 flex flex-col items-center gap-1.5 sm:right-4 sm:top-4 sm:gap-2">
            <button
              type="button"
              onClick={() => animateZoomTo((z) => z * ZOOM_BUTTON_STEP)}
              disabled={zoomFactor >= MAX_GLOBE_ZOOM - 0.01}
              aria-label="Acercar"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur transition hover:bg-paper/25 disabled:opacity-40 sm:h-14 sm:w-14"
            >
              <Plus className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <button
              type="button"
              onClick={() => animateZoomTo((z) => z / ZOOM_BUTTON_STEP)}
              disabled={zoomFactor <= MIN_GLOBE_ZOOM + 0.01}
              aria-label="Alejar"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur transition hover:bg-paper/25 disabled:opacity-40 sm:h-14 sm:w-14"
            >
              <Minus className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <button
              type="button"
              onClick={focusEurope}
              aria-label="Centrar en Europa"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur transition hover:bg-paper/25 sm:h-14 sm:w-14"
            >
              <Compass className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <span
              ref={zoomBadgeRef}
              className="rounded-full bg-canvas/75 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-paper/80 backdrop-blur"
            >
              {`${zoomFactor.toFixed(1)}×`}
            </span>
          </div>

          {pins.length === 0 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-8 text-center">
              <span className="rounded-full bg-canvas/80 px-5 py-2 text-sm text-paper/80">
                Todavía no hay recuerdos con ubicación en el mapa
              </span>
            </div>
          )}
        </div>

        {/* Selected place drawer */}
        {selectedPin && (
          <aside className="flex max-h-[42vh] w-full flex-col border-t border-paper/15 bg-[#1F1A19] md:max-h-none md:w-[300px] md:border-l md:border-t-0 lg:w-[380px]">
            <div className="flex items-start justify-between border-b border-paper/10 px-4 py-3 sm:px-5 sm:py-4">
              <div>
                <h3 className="font-serif text-xl text-paper sm:text-2xl">{selectedPin.name}</h3>
                <p className="text-xs text-paper/70 sm:text-sm">
                  {selectedPin.count} {selectedPin.count === 1 ? "recuerdo" : "recuerdos"}
                  {distanceFromHome !== null ? ` · a ${distanceFromHome.toLocaleString("es-ES")} km de casa` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPinId(null)}
                aria-label="Cerrar destino"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-paper/10 text-paper sm:h-12 sm:w-12"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 overflow-y-auto p-3 sm:gap-3 sm:p-4">
              {selectedMemories.map((m) => {
                const thumbUrl = m.thumbKey
                  ? `${r2PublicUrl}/${m.thumbKey}`
                  : m.type === "photo" && m.mediaKey
                    ? `${r2PublicUrl}/${m.mediaKey}`
                    : null;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMemory(m.id)}
                    className="group relative flex aspect-square flex-col overflow-hidden rounded-2xl bg-paper/10 text-left transition active:scale-95"
                  >
                    {thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbUrl} crossOrigin="anonymous" alt={m.caption ?? selectedPin.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-paper p-3 text-ink">
                        {m.type === "video" ? <Film className="mb-2 h-7 w-7 text-accent" /> : <FileText className="mb-2 h-7 w-7 text-accent" />}
                        <span className="line-clamp-3 text-center font-serif text-xs italic">
                          {m.caption ?? "Recuerdo"}
                        </span>
                      </div>
                    )}
                    {m.type === "video" && (
                      <span className="absolute right-2 top-2 rounded-full bg-canvas/80 px-2 py-0.5 text-xs text-paper">
                        Vídeo
                      </span>
                    )}
                    {m.caption && thumbUrl && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2">
                        <p className="line-clamp-2 text-xs text-paper">{m.caption}</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom destination quick-strip */}
      {pins.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-t border-paper/10 px-3 py-2 sm:px-5 sm:py-3">
          {pins.map((pin) => {
            const active = pin.id === selectedPinId;
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => focusPin(pin)}
                className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition sm:min-h-14 sm:gap-2 sm:px-5 sm:text-base ${
                  active ? "bg-accent text-paper" : "bg-paper/10 text-paper hover:bg-paper/20"
                }`}
              >
                <MapPin className="h-4 w-4" />
                <span>{pin.name}</span>
                <span className="rounded-full bg-black/25 px-2 py-0.5 text-xs">{pin.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
