"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { geoDistance, geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from "d3-geo";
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

const EUROPE_CENTER: [number, number] = [-14, -48];

function drawLabelPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  options: { fill: string; border: string; textColor: string }
) {
  ctx.save();
  ctx.font = "700 13px var(--font-plus-jakarta), sans-serif";
  const metrics = ctx.measureText(text);
  const padX = 9;
  const boxH = 22;
  const boxW = Math.ceil(metrics.width) + padX * 2;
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
  ctx.restore();
}

export function GloboInteractivo({
  memories,
  settings,
  r2PublicUrl,
  onSelectMemory,
  onClose,
}: GloboInteractivoProps) {
  const pins = useMemo(() => clusterMemoriesForGlobe(memories, 15), [memories]);
  const countriesGeo = useMemo(() => {
    const topo = countriesAtlas as unknown as Topology<{ countries: GeometryCollection }>;
    return feature(topo, topo.objects.countries);
  }, []);
  const graticule = useMemo(() => geoGraticule10(), []);

  const initialRotation = useMemo<[number, number]>(() => {
    if (pins[0]) return [-pins[0].lon, -pins[0].lat];
    if (settings.erasmusLon !== null && settings.erasmusLat !== null) {
      return [-settings.erasmusLon, -settings.erasmusLat];
    }
    return EUROPE_CENTER;
  }, [pins, settings.erasmusLat, settings.erasmusLon]);

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [zoomFactor, setZoomFactor] = useState<number>(1.35);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef<[number, number]>(initialRotation);
  const targetRotationRef = useRef<[number, number] | null>(null);
  const velocityRef = useRef<[number, number]>([0.08, 0]);
  const zoomRef = useRef<number>(1.35);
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

  useEffect(() => {
    zoomRef.current = zoomFactor;
  }, [zoomFactor]);

  const selectedPin = useMemo(
    () => pins.find((p) => p.id === selectedPinId) ?? null,
    [pins, selectedPinId]
  );

  const selectedMemories = useMemo(() => {
    if (!selectedPin) return [];
    const idSet = new Set(selectedPin.memoryIds);
    return memories.filter((m) => idSet.has(m.id));
  }, [memories, selectedPin]);

  const focusPin = useCallback((pin: GlobePin) => {
    setSelectedPinId(pin.id);
    targetRotationRef.current = [-pin.lon, -pin.lat];
    velocityRef.current = [0, 0];
    setZoomFactor((z) => Math.max(z, 1.85));
  }, []);

  const focusEurope = useCallback(() => {
    targetRotationRef.current = EUROPE_CENTER;
    velocityRef.current = [0, 0];
    setZoomFactor(1.75);
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const baseRadius = Math.min(width, height) * 0.39;
    const scale = baseRadius * zoomRef.current;
    const cx = width / 2;
    const cy = height / 2;

    const [rotLon, rotLat] = rotationRef.current;
    const projection = geoOrthographic()
      .scale(scale)
      .translate([cx, cy])
      .rotate([rotLon, rotLat, 0])
      .clipAngle(90);

    const path = geoPath(projection, ctx);

    // Subtle atmosphere halo (deep twilight blue glow)
    const halo = ctx.createRadialGradient(cx, cy, scale * 0.92, cx, cy, scale * 1.13);
    halo.addColorStop(0, "rgba(104, 168, 224, 0.24)");
    halo.addColorStop(1, "rgba(12, 22, 36, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, scale * 1.13, 0, Math.PI * 2);
    ctx.fill();

    // Ocean sphere (rich deep midnight navy)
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
    ctx.beginPath();
    path({ type: "Sphere" });
    ctx.fillStyle = oceanGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(147, 197, 253, 0.34)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Graticule
    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = "rgba(148, 197, 255, 0.11)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Countries (rich dark botanical sage green with crisp borders for high contrast from afar)
    ctx.beginPath();
    path(countriesGeo as never);
    ctx.fillStyle = "#2D5144";
    ctx.fill();
    ctx.strokeStyle = "#6EA28F";
    ctx.lineWidth = 0.9;
    ctx.stroke();

    const centerGeo: [number, number] = [-rotLon, -rotLat];

    // Great-circle dashed arcs from home to visited places
    if (settings.homeLat !== null && settings.homeLon !== null) {
      const homeCoord: [number, number] = [settings.homeLon, settings.homeLat];
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(242, 197, 109, 0.85)";
      ctx.lineWidth = 2;
      for (const pin of pins) {
        const interp = geoInterpolate(homeCoord, [pin.lon, pin.lat]);
        const coords: [number, number][] = [];
        for (let t = 0; t <= 24; t++) coords.push(interp(t / 24));
        ctx.beginPath();
        path({ type: "LineString", coordinates: coords });
        ctx.stroke();
      }
      ctx.restore();

      // Golden home marker
      if (geoDistance(homeCoord, centerGeo) < Math.PI / 2) {
        const hp = projection(homeCoord);
        if (hp) {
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

          drawLabelPill(ctx, settings.homeCity || settings.recipientLabel || "Casa", hp[0], hp[1] - 22, {
            fill: "rgba(9, 18, 30, 0.92)",
            border: "rgba(232, 184, 90, 0.8)",
            textColor: "#FDE6B0",
          });
        }
      }
    }

    // Visited destination pins
    const projected: ProjectedPin[] = [];
    for (const pin of pins) {
      const coord: [number, number] = [pin.lon, pin.lat];
      const visible = geoDistance(coord, centerGeo) < Math.PI / 2;
      const xy = visible ? projection(coord) : null;
      if (!xy) {
        projected.push({ pin, x: -999, y: -999, visible: false });
        continue;
      }

      projected.push({ pin, x: xy[0], y: xy[1], visible: true });
      const isSelected = pin.id === selectedPinId;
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
      ctx.font = "700 11px var(--font-plus-jakarta), sans-serif";
      ctx.fillStyle = "#FFFDF8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(pin.count), xy[0], xy[1] + 0.5);

      // High-contrast city label pill beneath pin
      drawLabelPill(ctx, pin.name, xy[0], xy[1] + radius + 17, {
        fill: "rgba(10, 17, 28, 0.92)",
        border: isSelected ? "rgba(242, 197, 109, 0.9)" : "rgba(251, 246, 238, 0.38)",
        textColor: "#FFFDF8",
      });
    }

    projectedPinsRef.current = projected;
    ctx.restore();
  }, [countriesGeo, graticule, pins, selectedPinId, settings.homeCity, settings.homeLat, settings.homeLon, settings.recipientLabel]);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (targetRotationRef.current) {
        const [curLon, curLat] = rotationRef.current;
        const [tgtLon, tgtLat] = targetRotationRef.current;
        const dLon = tgtLon - curLon;
        const dLat = tgtLat - curLat;
        if (Math.hypot(dLon, dLat) < 0.35) {
          rotationRef.current = [tgtLon, tgtLat];
          targetRotationRef.current = null;
        } else {
          rotationRef.current = [curLon + dLon * 0.14, curLat + dLat * 0.14];
        }
      } else if (!dragRef.current.active) {
        const [vx, vy] = velocityRef.current;
        if (Math.abs(vx) > 0.01 || Math.abs(vy) > 0.01) {
          const [lon, lat] = rotationRef.current;
          rotationRef.current = [lon + vx, Math.max(-75, Math.min(75, lat + vy))];
          const decay = Math.abs(vx) <= 0.1 && Math.abs(vy) <= 0.02 ? 1 : 0.94;
          velocityRef.current = [vx * decay, vy * decay];
        }
      }
      drawFrame();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [drawFrame]);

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
    if (Math.hypot(e.clientX - dragRef.current.startX, e.clientY - dragRef.current.startY) > 6) {
      dragRef.current.moved = true;
    }
    const sensitivity = 0.32 / zoomRef.current;
    const [lon, lat] = rotationRef.current;
    rotationRef.current = [lon + dx * sensitivity, Math.max(-75, Math.min(75, lat - dy * sensitivity))];
    velocityRef.current = [dx * sensitivity * 0.4, -dy * sensitivity * 0.4];
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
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
      const hit = findNearestPin(x, y, projectedPinsRef.current, 36);
      if (hit) focusPin(hit);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      dragRef.current.active = false;
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (pinchDistRef.current !== null && pinchDistRef.current > 0) {
        const delta = dist / pinchDistRef.current;
        zoomRef.current = Math.max(0.85, Math.min(3.5, zoomRef.current * delta));
      }
      pinchDistRef.current = dist;
    }
  };

  const handleTouchEnd = () => {
    if (pinchDistRef.current !== null) {
      pinchDistRef.current = null;
      setZoomFactor(zoomRef.current);
    }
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
      <div className="flex items-center justify-between gap-4 border-b border-paper/10 px-6 py-4">
        <div className="flex items-center gap-3.5">
          <CerquicaIsotipo className="h-10 w-10 shrink-0" showBackdrop={false} />
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <CerquicaWordmark size="md" />
              <span className="font-serif text-xl italic text-paper/75">
                · Por dónde ha estado {settings.senderName}
              </span>
            </div>
            <p className="text-xs text-paper/60">Mueve el globo con el dedo y toca un punto para ver sus recuerdos</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar mapa"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-paper/12 bg-paper/10 text-paper transition hover:bg-paper/20"
        >
          <X className="h-6 w-6" />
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
            onPointerCancel={handlePointerUp}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onWheel={(e) => setZoomFactor((z) => Math.max(0.85, Math.min(3.5, z - e.deltaY * 0.001)))}
            className="h-full w-full touch-none cursor-grab active:cursor-grabbing"
          />

          {/* Zoom & Europe controls */}
          <div className="absolute right-4 top-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setZoomFactor((z) => Math.min(3.5, z + 0.35))}
              aria-label="Acercar"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur hover:bg-paper/25"
            >
              <Plus className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => setZoomFactor((z) => Math.max(0.85, z - 0.35))}
              aria-label="Alejar"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur hover:bg-paper/25"
            >
              <Minus className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={focusEurope}
              aria-label="Centrar en Europa"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-paper/15 text-paper backdrop-blur hover:bg-paper/25"
            >
              <Compass className="h-6 w-6" />
            </button>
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
          <aside className="flex max-h-[48vh] w-full flex-col border-t border-paper/15 bg-[#1F1A19] md:max-h-none md:w-[380px] md:border-l md:border-t-0">
            <div className="flex items-start justify-between border-b border-paper/10 px-5 py-4">
              <div>
                <h3 className="font-serif text-2xl text-paper">{selectedPin.name}</h3>
                <p className="text-sm text-paper/70">
                  {selectedPin.count} {selectedPin.count === 1 ? "recuerdo" : "recuerdos"}
                  {distanceFromHome !== null ? ` · a ${distanceFromHome.toLocaleString("es-ES")} km de casa` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPinId(null)}
                aria-label="Cerrar destino"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-paper/10 text-paper"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 overflow-y-auto p-4">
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
        <div className="flex gap-2 overflow-x-auto border-t border-paper/10 px-5 py-3">
          {pins.map((pin) => {
            const active = pin.id === selectedPinId;
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => focusPin(pin)}
                className={`flex min-h-14 shrink-0 items-center gap-2 rounded-full px-5 text-base font-medium transition ${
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
