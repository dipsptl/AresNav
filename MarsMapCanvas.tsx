import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BatteryCharging,
  Bot,
  Box,
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  FlaskConical,
  Map as MapIcon,
  Maximize2,
  Mountain,
  Pause,
  Play,
  Radiation,
  Radio,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Wind,
  ZoomIn,
  ZoomOut,
  AlertTriangle,
} from 'lucide-react';
import { SUIT_STEEP_SLOPE_THRESHOLD_DEG } from '../data/marsZones';
import type {
  CollectedSample,
  ComputedRoute,
  LandingZone,
  LavaTubeShelter,
  LayerId,
  MapClickMode,
  NormalizedCoord,
  RouteStrategy,
  ScienceTarget,
} from '../types/mars';
import {
  type HazardAlertState,
  interpolateAlongRoute,
  normToMarsLatLon,
  sampleCellAt,
} from '../utils/pathfinding';
import {
  buildSmoothTopographyOverlay,
  renderProceduralMarsTerrain,
} from '../utils/marsTerrainTexture';
import { Mars3DTerrainViewport } from './Mars3DTerrainViewport';
import { Rover3DOverlay } from './Rover3DOverlay';
import {
  CURATED_PERSEVERANCE_PHOTOS,
  type PerseverancePhoto,
} from '../utils/nasaMarsFeed';

interface MarsMapCanvasProps {
  zone: LandingZone;
  activeLayers: Record<LayerId, boolean>;
  clickMode: MapClickMode;
  startCoord: NormalizedCoord;
  targetCoord: NormalizedCoord;
  routes: Record<'safest' | 'fastest' | 'science', ComputedRoute>;
  selectedStrategy: 'safest' | 'fastest' | 'science';
  emergencyRoute: ComputedRoute | null;
  hazardAlert: HazardAlertState | null;
  uhfShadowGrid: number[][];
  astronautPos: NormalizedCoord;
  astronautHeadingRad: number;
  eva2Pos?: NormalizedCoord;
  eva2HeadingRad?: number;
  separationMeters?: number;
  umbilicalShared?: boolean;
  scoutRover?: {
    active: boolean;
    x: number;
    y: number;
    headingRad: number;
    isClear: boolean;
    progressRatio: number;
    wheelSlipPct: number;
    pitchDeg: number;
    rollDeg: number;
    relayActive: boolean;
    relayModeLabel: string;
    isMoving?: boolean;
  };
  manualRoverTrail?: NormalizedCoord[];
  driveRoverActive?: boolean;
  onToggleDriveRover?: () => void;
  onSetDriveInput?: (dir: { x: number; y: number } | null) => void;
  isSimulating: boolean;
  visorHudActive?: boolean;
  remainingO2Pct?: number;
  heartRateBpm?: number;
  metabolicKcalHr?: number;
  collectedSamples?: CollectedSample[];
  nearbySciencePoi?: ScienceTarget | null;
  onCollectSample?: (target: ScienceTarget) => void;
  onMapClick: (coord: NormalizedCoord) => void;
  onSelectTargetFromPoi: (coord: NormalizedCoord) => void;
  onPoiPing?: () => void;
  roverPhotos?: PerseverancePhoto[];
  roverFeedStatus?: 'idle' | 'loading' | 'live' | 'cached';
  liveStatusStrip?: {
    o2Pct: number;
    batteryPct: number;
    uhfStatus: 'STRONG' | 'SHADOW';
    uhfLabel: string;
    isSimulating: boolean;
    isPaused: boolean;
    hazardActive: boolean;
    onToggleSimulation: () => void;
    onResetSimulation: () => void;
    onTriggerSolarStorm: () => void;
  };
}

type SelectedPoi =
  | { kind: 'science'; data: ScienceTarget }
  | { kind: 'shelter'; data: LavaTubeShelter }
  | { kind: 'rover' }
  | null;

const ROUTE_COLORS: Record<RouteStrategy, string> = {
  safest: '#10B981', // Emerald
  fastest: '#06B6D4', // Cyan
  science: '#A78BFA', // Violet
  emergency: '#F59E0B', // Telemetry Amber
};

function pointsToSvgPath(
  points: { x: number; y: number }[],
  w: number,
  h: number
): string {
  if (points.length === 0) return '';
  return points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * w).toFixed(1)} ${(p.y * h).toFixed(1)}`)
    .join(' ');
}

export const MarsMapCanvas: React.FC<MarsMapCanvasProps> = ({
  zone,
  activeLayers,
  clickMode,
  startCoord,
  targetCoord,
  routes,
  selectedStrategy,
  emergencyRoute,
  hazardAlert,
  uhfShadowGrid,
  astronautPos,
  astronautHeadingRad,
  eva2Pos,
  eva2HeadingRad = 0,
  separationMeters = 18,
  umbilicalShared = false,
  scoutRover,
  manualRoverTrail = [],
  driveRoverActive = false,
  onToggleDriveRover,
  onSetDriveInput,
  isSimulating,
  visorHudActive = false,
  remainingO2Pct = 100,
  heartRateBpm = 84,
  metabolicKcalHr = 245,
  collectedSamples = [],
  nearbySciencePoi = null,
  onCollectSample,
  onMapClick,
  onSelectTargetFromPoi,
  onPoiPing,
  roverPhotos,
  roverFeedStatus = 'cached',
  liveStatusStrip,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const baseTerrainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [reset3dSignal, setReset3dSignal] = useState(0);
  const [zoom3dSignal, setZoom3dSignal] = useState<{ delta: number; seq: number } | null>(null);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);

  const [hoverNorm, setHoverNorm] = useState<NormalizedCoord | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<SelectedPoi>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [roverPhotoIdx, setRoverPhotoIdx] = useState(0);
  const [failedRoverPhotoIds, setFailedRoverPhotoIds] = useState<Record<number, boolean>>({});

  const availableRoverPhotos =
    roverPhotos && roverPhotos.length > 0 ? roverPhotos : CURATED_PERSEVERANCE_PHOTOS;
  const activeRoverPhoto =
    availableRoverPhotos[roverPhotoIdx % availableRoverPhotos.length] ??
    availableRoverPhotos[0];

  // Reset pan/zoom & POI when switching zone
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setReset3dSignal((s) => s + 1);
    setSelectedPoi(null);
    setImgFailed(false);
  }, [zone.id]);

  // Render crisp procedural Martian satellite terrain base layer (instant & Vercel-safe)
  useEffect(() => {
    const baseCanvas = baseTerrainCanvasRef.current;
    if (!baseCanvas) return;
    renderProceduralMarsTerrain(baseCanvas, zone);
  }, [zone]);

  // Precompute smooth bilinearly-interpolated topography & UHF shadow overlay (no blocky squares)
  const smoothTopoCanvas = useMemo(
    () => (activeLayers.topography ? buildSmoothTopographyOverlay(zone, uhfShadowGrid) : null),
    [zone, uhfShadowGrid, activeLayers.topography]
  );

  // Draw multi-mission telemetry canvas overlay (Topography/Slope, Weather/Wind, Radiation/Solar)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    let animFrame = 0;
    let startTime = performance.now();

    const drawFrame = (now: number) => {
      const elapsedSec = (now - startTime) / 1000;
      ctx.clearRect(0, 0, width, height);

      const cols = zone.gridCols;
      const rows = zone.gridRows;
      const cellW = width / cols;
      const cellH = height / rows;

      // 1. TOPOGRAPHY, SLOPE & UHF RADIO SHADOW (Smooth Bilinear Overlay + Fine Contour Isolines)
      if (activeLayers.topography) {
        if (smoothTopoCanvas) {
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(smoothTopoCanvas, 0, 0, width, height);
          ctx.restore();
        }

        // Crisp 25° Suit Slope Safety Cutoff Contour via Marching Squares
        ctx.strokeStyle = 'rgba(254, 202, 202, 0.52)';
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        for (let r = 0; r < rows - 1; r++) {
          for (let c = 0; c < cols - 1; c++) {
            const s0 = zone.grid[r][c].slopeDeg;
            const s1 = zone.grid[r][c + 1].slopeDeg;
            const s2 = zone.grid[r + 1][c + 1].slopeDeg;
            const s3 = zone.grid[r + 1][c].slopeDeg;

            const pts: [number, number][] = [];
            const cx = (c + 0.5) * cellW;
            const cy = (r + 0.5) * cellH;

            if ((s0 < SUIT_STEEP_SLOPE_THRESHOLD_DEG) !== (s1 < SUIT_STEEP_SLOPE_THRESHOLD_DEG)) {
              const t = (SUIT_STEEP_SLOPE_THRESHOLD_DEG - s0) / (s1 - s0);
              pts.push([cx + t * cellW, cy]);
            }
            if ((s1 < SUIT_STEEP_SLOPE_THRESHOLD_DEG) !== (s2 < SUIT_STEEP_SLOPE_THRESHOLD_DEG)) {
              const t = (SUIT_STEEP_SLOPE_THRESHOLD_DEG - s1) / (s2 - s1);
              pts.push([cx + cellW, cy + t * cellH]);
            }
            if ((s2 < SUIT_STEEP_SLOPE_THRESHOLD_DEG) !== (s3 < SUIT_STEEP_SLOPE_THRESHOLD_DEG)) {
              const t = (SUIT_STEEP_SLOPE_THRESHOLD_DEG - s2) / (s3 - s2);
              pts.push([cx + (1 - t) * cellW, cy + cellH]);
            }
            if ((s3 < SUIT_STEEP_SLOPE_THRESHOLD_DEG) !== (s0 < SUIT_STEEP_SLOPE_THRESHOLD_DEG)) {
              const t = (SUIT_STEEP_SLOPE_THRESHOLD_DEG - s3) / (s0 - s3);
              pts.push([cx, cy + (1 - t) * cellH]);
            }

            if (pts.length >= 2) {
              ctx.moveTo(pts[0][0], pts[0][1]);
              ctx.lineTo(pts[1][0], pts[1][1]);
            }
          }
        }
        ctx.stroke();

        // Marching-squares elevation contour isolines every 25m (minor) / 75m (major)
        let minElev = Infinity;
        let maxElev = -Infinity;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const e = zone.grid[r][c].elevationM;
            if (e < minElev) minElev = e;
            if (e > maxElev) maxElev = e;
          }
        }

        const step = 25;
        const firstLevel = Math.ceil(minElev / step) * step;
        ctx.lineWidth = 0.9;

        for (let level = firstLevel; level <= maxElev; level += step) {
          const isMajor = Math.abs(level % 75) < step;
          ctx.strokeStyle = isMajor
            ? 'rgba(56, 189, 248, 0.42)'
            : 'rgba(255, 224, 188, 0.17)';
          ctx.beginPath();

          for (let r = 0; r < rows - 1; r++) {
            for (let c = 0; c < cols - 1; c++) {
              const v0 = zone.grid[r][c].elevationM;
              const v1 = zone.grid[r][c + 1].elevationM;
              const v2 = zone.grid[r + 1][c + 1].elevationM;
              const v3 = zone.grid[r + 1][c].elevationM;

              const pts: [number, number][] = [];
              const cx = (c + 0.5) * cellW;
              const cy = (r + 0.5) * cellH;

              if ((v0 < level) !== (v1 < level)) {
                const t = (level - v0) / (v1 - v0);
                pts.push([cx + t * cellW, cy]);
              }
              if ((v1 < level) !== (v2 < level)) {
                const t = (level - v1) / (v2 - v1);
                pts.push([cx + cellW, cy + t * cellH]);
              }
              if ((v2 < level) !== (v3 < level)) {
                const t = (level - v2) / (v3 - v2);
                pts.push([cx + (1 - t) * cellW, cy + cellH]);
              }
              if ((v3 < level) !== (v0 < level)) {
                const t = (level - v3) / (v0 - v3);
                pts.push([cx, cy + (1 - t) * cellH]);
              }

              if (pts.length >= 2) {
                ctx.moveTo(pts[0][0], pts[0][1]);
                ctx.lineTo(pts[1][0], pts[1][1]);
              }
            }
          }
          ctx.stroke();
        }
      }

      // 2. RADIATION & SOLAR (DONKI / Curiosity RAD)
      if (activeLayers.radiation) {
        for (const rz of zone.radiationZones) {
          const cx = rz.centerX * width;
          const cy = rz.centerY * height;
          const radPx = rz.radius * width;
          const grad = ctx.createRadialGradient(cx, cy, radPx * 0.08, cx, cy, radPx);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0.36)');
          grad.addColorStop(0.55, 'rgba(245, 158, 11, 0.16)');
          grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, radPx, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(cx, cy, radPx * 0.68, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Safe shelter shielding radius rings
        for (const shelter of zone.shelters) {
          const sx = shelter.x * width;
          const sy = shelter.y * height;
          ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
          ctx.fillStyle = 'rgba(16, 185, 129, 0.10)';
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(sx, sy, 32, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Active Emergency Solar Flare / Dust Alert Overlay (Always visible when alert active!)
      if (hazardAlert?.active) {
        const hx = hazardAlert.stormCenter.x * width;
        const hy = hazardAlert.stormCenter.y * height;
        const hRad = hazardAlert.stormRadius * width;
        const pulse = 0.85 + 0.15 * Math.sin(elapsedSec * 3.5);

        const hGrad = ctx.createRadialGradient(hx, hy, hRad * 0.05, hx, hy, hRad * 1.25);
        hGrad.addColorStop(0, `rgba(239, 68, 68, ${0.46 * pulse})`);
        hGrad.addColorStop(0.55, 'rgba(245, 158, 11, 0.25)');
        hGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.arc(hx, hy, hRad * 1.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(248, 113, 113, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 4]);
        ctx.beginPath();
        ctx.arc(hx, hy, hRad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#FECACA';
        ctx.textAlign = 'center';
        ctx.fillText(
          `DONKI ${hazardAlert.flareClass} SEP / DUST SQUALL`,
          hx,
          Math.max(20, hy - hRad - 8)
        );
      }

      // 3. WEATHER & DUST (InSight / MARCI)
      if (activeLayers.weather) {
        const df = zone.dustFront;
        const dx = df.centerX * width;
        const dy = df.centerY * height;
        const rx = df.radiusX * width;
        const ry = df.radiusY * height;

        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(df.angleRad);
        const dustGrad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, Math.max(rx, ry));
        dustGrad.addColorStop(0, 'rgba(217, 119, 6, 0.34)');
        dustGrad.addColorStop(0.6, 'rgba(217, 119, 6, 0.16)');
        dustGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
        ctx.fillStyle = dustGrad;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 0.88, ry * 0.88, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Wind vectors every 4th grid cell
        for (let r = 2; r < rows; r += 4) {
          for (let c = 3; c < cols; c += 5) {
            const cell = zone.grid[r][c];
            const px = (c + 0.5) * cellW;
            const py = (r + 0.5) * cellH;
            const drift = (elapsedSec * cell.windSpeedMs * 1.4) % 14;

            const vx = Math.cos(cell.windDirRad);
            const vy = Math.sin(cell.windDirRad);
            const len = 12 + Math.min(18, cell.windSpeedMs * 1.1);

            const sx = px + vx * (drift - 7);
            const sy = py + vy * (drift - 7);
            const ex = sx + vx * len;
            const ey = sy + vy * len;

            const highWind = cell.windSpeedMs > 12;
            ctx.strokeStyle = highWind
              ? 'rgba(251, 191, 36, 0.85)'
              : 'rgba(125, 211, 252, 0.65)';
            ctx.lineWidth = highWind ? 1.7 : 1.25;

            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);
            // Arrowhead
            const headLen = 5;
            const angle = Math.atan2(vy, vx);
            ctx.lineTo(
              ex - headLen * Math.cos(angle - Math.PI / 6),
              ey - headLen * Math.sin(angle - Math.PI / 6)
            );
            ctx.moveTo(ex, ey);
            ctx.lineTo(
              ex - headLen * Math.cos(angle + Math.PI / 6),
              ey - headLen * Math.sin(angle + Math.PI / 6)
            );
            ctx.stroke();
          }
        }
      }

      if (activeLayers.weather || hazardAlert?.active) {
        animFrame = requestAnimationFrame(drawFrame);
      }
    };

    animFrame = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(animFrame);
  }, [zone, activeLayers, hazardAlert, smoothTopoCanvas]);

  const clientToNormalized = (clientX: number, clientY: number): NormalizedCoord | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    // Account for transform: translate(pan.x, pan.y) scale(zoom) from center
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const localX = (clientX - cx - pan.x) / zoom + rect.width / 2;
    const localY = (clientY - cy - pan.y) / zoom + rect.height / 2;

    const nx = Math.max(0.01, Math.min(0.99, localX / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, localY / rect.height));
    return { x: nx, y: ny };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button[data-poi="true"]')) return;
    setIsDragging(true);
    dragOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const norm = clientToNormalized(e.clientX, e.clientY);
    setHoverNorm(norm);

    if (isDragging && dragOriginRef.current) {
      const dx = e.clientX - dragOriginRef.current.x;
      const dy = e.clientY - dragOriginRef.current.y;
      if (Math.hypot(dx, dy) > 4) {
        dragOriginRef.current.moved = true;
      }
      if (zoom > 1 && dragOriginRef.current.moved) {
        const stage = stageRef.current;
        if (stage) {
          const maxPanX = ((zoom - 1) * stage.clientWidth) / 2;
          const maxPanY = ((zoom - 1) * stage.clientHeight) / 2;
          setPan({
            x: Math.max(-maxPanX, Math.min(maxPanX, dragOriginRef.current.panX + dx)),
            y: Math.max(-maxPanY, Math.min(maxPanY, dragOriginRef.current.panY + dy)),
          });
        }
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMoved = dragOriginRef.current?.moved ?? false;
    setIsDragging(false);
    dragOriginRef.current = null;

    if (!wasMoved) {
      if ((e.target as HTMLElement).closest('button[data-poi="true"]')) return;
      setSelectedPoi(null);
      const norm = clientToNormalized(e.clientX, e.clientY);
      if (norm && clickMode !== 'inspect') {
        onMapClick(norm);
      }
    }
  };

  const adjustZoom = (delta: number) => {
    if (viewMode === '3d') {
      setZoom3dSignal((prev) => ({ delta, seq: (prev?.seq ?? 0) + 1 }));
      return;
    }
    setZoom((prev) => {
      const next = Math.max(1, Math.min(2.75, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const hoverTelemetry = useMemo(() => {
    if (!hoverNorm) return null;
    const cell = sampleCellAt(zone, hoverNorm, hazardAlert);
    const latLon = normToMarsLatLon(zone, hoverNorm);
    return {
      ...cell,
      ...latLon,
    };
  }, [zone, hoverNorm, hazardAlert]);

  const svgW = 1000;
  const svgH = 562.5;

  const activeRoute =
    hazardAlert?.active && emergencyRoute ? emergencyRoute : routes[selectedStrategy];

  // Fading dual Rocker-Bogie tire track segments behind the Scout Rover (supports both autonomous & manual driving)
  const roverTrackSegments = useMemo(() => {
    if (!scoutRover) return [];
    const samples: { x: number; y: number; h: number }[] = [];

    if (manualRoverTrail.length >= 2) {
      const recent = manualRoverTrail.slice(-34);
      for (let i = 0; i < recent.length; i++) {
        const pt = recent[i];
        const next = recent[i + 1] ?? pt;
        const h =
          next !== pt
            ? Math.atan2(next.y - pt.y, next.x - pt.x)
            : scoutRover.headingRad;
        samples.push({ x: pt.x * svgW, y: pt.y * svgH, h });
      }
      const last = recent[recent.length - 1];
      if (Math.hypot(scoutRover.x - last.x, scoutRover.y - last.y) > 0.001) {
        samples.push({
          x: scoutRover.x * svgW,
          y: scoutRover.y * svgH,
          h: scoutRover.headingRad,
        });
      }
    } else if (scoutRover.active && scoutRover.progressRatio > 0.01) {
      const trailSpan = Math.min(0.28, scoutRover.progressRatio);
      const steps = 24;
      for (let i = 0; i <= steps; i++) {
        const t = scoutRover.progressRatio - trailSpan * (1 - i / steps);
        const pt = interpolateAlongRoute(activeRoute, Math.max(0, t));
        samples.push({ x: pt.x * svgW, y: pt.y * svgH, h: pt.headingRad });
      }
    }

    if (samples.length < 2) return [];

    const halfGauge = 5.4;
    const segs: {
      x1L: number;
      y1L: number;
      x2L: number;
      y2L: number;
      x1R: number;
      y1R: number;
      x2R: number;
      y2R: number;
      opacity: number;
    }[] = [];

    for (let i = 1; i < samples.length; i++) {
      const p0 = samples[i - 1];
      const p1 = samples[i];
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x) || p1.h;
      const nx = -Math.sin(angle) * halfGauge;
      const ny = Math.cos(angle) * halfGauge;
      const fade = Math.pow(i / (samples.length - 1), 1.35);

      segs.push({
        x1L: p0.x + nx,
        y1L: p0.y + ny,
        x2L: p1.x + nx,
        y2L: p1.y + ny,
        x1R: p0.x - nx,
        y1R: p0.y - ny,
        x2R: p1.x - nx,
        y2R: p1.y - ny,
        opacity: Number((0.08 + fade * 0.58).toFixed(2)),
      });
    }
    return segs;
  }, [scoutRover, manualRoverTrail, activeRoute]);

  const showShelters = activeLayers.radiation || Boolean(hazardAlert?.active);

  // Collision-free placement solver for SCOUT ROVER, EVA-1 / EVA-1 LIVE, and EVA-2 labels
  const labelLayout = useMemo(() => {
    interface Box {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }

    const overlaps = (a: Box, b: Box, pad = 5): boolean =>
      !(a.x2 + pad <= b.x1 || a.x1 >= b.x2 + pad || a.y2 + pad <= b.y1 || a.y1 >= b.y2 + pad);

    const overlapArea = (a: Box, b: Box, pad = 4): number => {
      const ox = Math.max(0, Math.min(a.x2 + pad, b.x2) - Math.max(a.x1 - pad, b.x1));
      const oy = Math.max(0, Math.min(a.y2 + pad, b.y2) - Math.max(a.y1 - pad, b.y1));
      return ox * oy;
    };

    const pickPlacement = (
      ax: number,
      ay: number,
      w: number,
      h: number,
      candidates: [number, number][],
      obstacles: Box[]
    ): { x: number; y: number; box: Box } => {
      let best = {
        x: ax + candidates[0][0],
        y: ay + candidates[0][1],
        box: {
          x1: ax + candidates[0][0] - w / 2,
          y1: ay + candidates[0][1] - h / 2,
          x2: ax + candidates[0][0] + w / 2,
          y2: ay + candidates[0][1] + h / 2,
        },
      };
      let bestScore = Infinity;

      for (const [dx, dy] of candidates) {
        const cx = Math.max(w / 2 + 8, Math.min(svgW - w / 2 - 8, ax + dx));
        const cy = Math.max(h / 2 + 8, Math.min(svgH - h / 2 - 8, ay + dy));
        const box: Box = {
          x1: cx - w / 2,
          y1: cy - h / 2,
          x2: cx + w / 2,
          y2: cy + h / 2,
        };
        let penalty = 0;
        for (const obs of obstacles) {
          if (overlaps(box, obs, 5)) {
            penalty += 1000 + overlapArea(box, obs, 5);
          }
        }
        if (penalty === 0) {
          return { x: cx, y: cy, box };
        }
        if (penalty < bestScore) {
          bestScore = penalty;
          best = { x: cx, y: cy, box };
        }
      }
      return best;
    };

    const e1x = astronautPos.x * svgW;
    const e1y = astronautPos.y * svgH;
    const e2x = eva2Pos ? eva2Pos.x * svgW : -999;
    const e2y = eva2Pos ? eva2Pos.y * svgH : -999;
    const rx = scoutRover ? scoutRover.x * svgW : -999;
    const ry = scoutRover ? scoutRover.y * svgH : -999;

    const obstacles: Box[] = [
      { x1: e1x - 13, y1: e1y - 13, x2: e1x + 13, y2: e1y + 13 },
      {
        x1: startCoord.x * svgW - 12,
        y1: startCoord.y * svgH - 12,
        x2: startCoord.x * svgW + 12,
        y2: startCoord.y * svgH + 12,
      },
      {
        x1: targetCoord.x * svgW - 30,
        y1: targetCoord.y * svgH - 28,
        x2: targetCoord.x * svgW + 30,
        y2: targetCoord.y * svgH + 12,
      },
    ];
    if (eva2Pos) {
      obstacles.push({ x1: e2x - 11, y1: e2y - 11, x2: e2x + 11, y2: e2y + 11 });
    }
    if (scoutRover) {
      obstacles.push({ x1: rx - 25, y1: ry - 22, x2: rx + 25, y2: ry + 22 });
    }

    const eva1Text = isSimulating ? 'EVA-1 LIVE' : 'EVA-1';
    const eva1W = isSimulating ? 74 : 46;
    const eva1Place = pickPlacement(
      e1x,
      e1y,
      eva1W,
      15,
      [
        [0, 23],
        [0, -24],
        [56, 0],
        [-56, 0],
        [48, 22],
        [-48, -22],
      ],
      obstacles
    );
    obstacles.push(eva1Place.box);

    let eva2Place: { x: number; y: number } | null = null;
    if (eva2Pos) {
      const res2 = pickPlacement(
        e2x,
        e2y,
        44,
        14,
        [
          [0, 21],
          [0, -21],
          [-44, 0],
          [44, 0],
          [-40, 21],
          [40, -21],
        ],
        obstacles
      );
      obstacles.push(res2.box);
      eva2Place = { x: res2.x, y: res2.y };
    }

    let roverPlace: {
      x: number;
      y: number;
      text: string;
      width: number;
    } | null = null;
    if (scoutRover) {
      const roverText = scoutRover.relayActive
        ? 'ROVER UHF RELAY'
        : driveRoverActive
        ? 'SCOUT ROVER · WASD'
        : 'SCOUT ROVER';
      const roverW = scoutRover.relayActive || driveRoverActive ? 114 : 86;
      const resR = pickPlacement(
        rx,
        ry,
        roverW,
        15,
        [
          [0, -34],
          [0, 35],
          [-70, -24],
          [70, -24],
          [-70, 26],
          [70, 26],
          [0, -52],
          [0, 52],
        ],
        obstacles
      );
      roverPlace = { x: resR.x, y: resR.y, text: roverText, width: roverW };
    }

    return { eva1Text, eva1W, eva1Place, eva2Place, roverPlace };
  }, [
    astronautPos.x,
    astronautPos.y,
    eva2Pos,
    scoutRover,
    startCoord.x,
    startCoord.y,
    targetCoord.x,
    targetCoord.y,
    isSimulating,
    driveRoverActive,
  ]);

  return (
    <div className="relative flex flex-col w-full shrink-0 ares-panel !border-2 !border-black ring-1 ring-sky-400/20 shadow-[0_12px_36px_rgba(0,0,0,0.85)] rounded-lg overflow-hidden">
      {/* Compact Map Header Utility Bar */}
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-1 sm:gap-2 px-2 sm:px-3 py-1 bg-[#070B14]/90 border-b border-sky-500/20 shrink-0">
        <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 w-full sm:w-auto sm:flex-1">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Compass className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-400 shrink-0" />
            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-slate-300 min-w-0 truncate">
              <span className="font-display font-bold text-xs sm:text-sm ares-text-metallic whitespace-nowrap">
                {zone.name}
              </span>
              <span className="text-slate-500 hidden sm:inline shrink-0" aria-hidden="true">·</span>
              <span className="text-slate-300 truncate hidden sm:inline">{zone.regionSubtitle}</span>
              <span className="hidden 2xl:inline text-slate-600 shrink-0" aria-hidden="true">·</span>
              <span className="hidden 2xl:inline font-mono tabular-nums text-emerald-400 whitespace-nowrap shrink-0">
                {zone.mapWidthKm.toFixed(1)} × {zone.mapHeightKm.toFixed(2)} km sector
              </span>
            </div>
          </div>

          <span className="sm:hidden font-mono tabular-nums text-[10px] text-emerald-400 whitespace-nowrap shrink-0">
            {zone.mapWidthKm.toFixed(0)}×{zone.mapHeightKm.toFixed(1)} km
          </span>
        </div>

        {/* Zoom, Reset & DRIVE ROVER Controls + Compact 2D/3D Switch */}
        <div className="flex items-center justify-between sm:justify-end gap-1 sm:gap-1.5 w-full sm:w-auto shrink-0">
          <div
            role="group"
            aria-label="Map view mode"
            className="inline-flex items-center p-0.5 rounded-md border border-sky-500/35 bg-[#050811]"
          >
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              aria-pressed={viewMode === '2d'}
              title="2D Tactical Map View"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-display font-bold tracking-wider transition-all cursor-pointer ${
                viewMode === '2d'
                  ? 'bg-sky-500/25 text-sky-100 border border-sky-400/60 shadow-[0_0_10px_rgba(56,189,248,0.22)]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <MapIcon className="w-3 h-3 shrink-0" />
              <span>2D</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              aria-pressed={viewMode === '3d'}
              title="3D Satellite Terrain View"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-display font-bold tracking-wider transition-all cursor-pointer ${
                viewMode === '3d'
                  ? 'bg-orange-500/25 text-orange-100 border border-orange-400/70 shadow-[0_0_12px_rgba(249,115,22,0.28)]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Box className="w-3 h-3 shrink-0" />
              <span>3D</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-orange-300 mr-1">
              {viewMode === '3d' ? '3D' : `${zoom.toFixed(2)}×`}
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(-0.35)}
              disabled={viewMode === '2d' && zoom <= 1}
              aria-label="Zoom out map"
              className="p-1 rounded-md border border-sky-500/35 bg-gradient-to-b from-slate-800/80 to-slate-950/90 text-sky-200 hover:text-white hover:border-sky-400 disabled:opacity-40 transition-all cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.35)}
              disabled={viewMode === '2d' && zoom >= 2.75}
              aria-label="Zoom in map"
              className="p-1 rounded-md border border-sky-500/35 bg-gradient-to-b from-slate-800/80 to-slate-950/90 text-sky-200 hover:text-white hover:border-sky-400 disabled:opacity-40 transition-all cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (viewMode === '3d') {
                  setReset3dSignal((s) => s + 1);
                } else {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }
              }}
              aria-label="Reset map view"
              className="px-1.5 sm:px-2 py-0.5 rounded-md border border-orange-500/40 bg-gradient-to-b from-orange-950/50 to-slate-950/90 text-[10px] sm:text-[11px] font-medium text-orange-200 hover:text-white hover:border-orange-400 transition-all whitespace-nowrap cursor-pointer flex items-center gap-1"
            >
              <Maximize2 className="w-3 h-3 text-orange-300 shrink-0" />
              <span className="sm:hidden">Reset</span>
              <span className="hidden sm:inline">Reset View</span>
            </button>
            {onToggleDriveRover && (
              <button
                type="button"
                onClick={onToggleDriveRover}
                aria-pressed={driveRoverActive}
                title="Toggle manual Scout Rover driving (WASD / Arrow Keys / Mini D-Pad)"
                className={`px-2 py-0.5 rounded-md border text-[10px] sm:text-[11px] font-display font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                  driveRoverActive
                    ? 'border-teal-400 bg-teal-500/25 text-teal-100 shadow-[0_0_14px_rgba(45,212,191,0.35)]'
                    : 'border-teal-500/40 bg-gradient-to-b from-teal-950/50 to-slate-950/90 text-teal-200 hover:text-white hover:border-teal-400'
                }`}
              >
                <Bot className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                <span>{driveRoverActive ? 'ROVER ON' : 'DRIVE ROVER'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Emergency Re-Route Active Banner */}
      {hazardAlert?.active && (
        <div
          role="alert"
          className="flex flex-col gap-1.5 px-4 py-2.5 bg-gradient-to-r from-rose-950/95 via-orange-950/90 to-rose-950/95 border-b border-orange-500/60 text-rose-100 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />
              <span className="font-semibold text-orange-300 whitespace-nowrap">
                NASA DONKI {hazardAlert.flareClass} Solar Storm &amp; Dust Front Detected
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">·</span>
              <span className="text-rose-100/95">
                Target Shelter:{' '}
                <strong className="text-emerald-300 font-medium">
                  {emergencyRoute?.targetShelter?.name ?? 'Lava Tube Shelter'}
                </strong>
              </span>
            </div>
            {emergencyRoute && (
              <span className="font-mono tabular-nums text-orange-200 whitespace-nowrap">
                Shelter ETA: {emergencyRoute.walkTimeMinutes} min · {emergencyRoute.distanceKm} km
              </span>
            )}
          </div>
          <div className="pl-6 text-[11.5px] font-medium text-amber-200/95 leading-snug">
            Earth round-trip latency (28m 36s) exceeds safe response window — AresNav Onboard AI executing immediate autonomous re-route to nearest shelter.
          </div>
        </div>
      )}

      {/* Interactive Map Stage (Fills remaining desktop viewport cleanly with zero coordinate drift) */}
      <div
        ref={stageRef}
        onPointerDown={viewMode === '2d' ? handlePointerDown : undefined}
        onPointerMove={viewMode === '2d' ? handlePointerMove : undefined}
        onPointerUp={viewMode === '2d' ? handlePointerUp : undefined}
        onPointerLeave={
          viewMode === '2d'
            ? () => {
                setIsDragging(false);
                setHoverNorm(null);
              }
            : undefined
        }
        className={`relative w-full h-[max(440px,calc(100dvh-235px))] sm:h-[max(500px,calc(100dvh-225px))] md:h-[max(620px,calc(100dvh-178px))] lg:h-[max(660px,calc(100vh-142px))] bg-[#05070C] overflow-hidden select-none ${
          viewMode === '3d'
            ? 'cursor-grab active:cursor-grabbing'
            : clickMode === 'inspect'
            ? zoom > 1
              ? 'cursor-grab active:cursor-grabbing'
              : 'cursor-crosshair'
            : 'cursor-crosshair'
        }`}
      >
        {viewMode === '3d' ? (
          <Mars3DTerrainViewport
            zone={zone}
            activeLayers={activeLayers}
            clickMode={clickMode}
            startCoord={startCoord}
            targetCoord={targetCoord}
            routes={routes}
            selectedStrategy={selectedStrategy}
            emergencyRoute={emergencyRoute}
            hazardAlert={hazardAlert}
            uhfShadowGrid={uhfShadowGrid}
            astronautPos={astronautPos}
            astronautHeadingRad={astronautHeadingRad}
            eva2Pos={eva2Pos}
            eva2HeadingRad={eva2HeadingRad}
            umbilicalShared={umbilicalShared}
            scoutRover={scoutRover}
            manualRoverTrail={manualRoverTrail}
            driveRoverActive={driveRoverActive}
            isSimulating={isSimulating}
            collectedSamples={collectedSamples}
            resetSignal={reset3dSignal}
            zoomSignal={zoom3dSignal}
            onMapClick={onMapClick}
            onHoverNormChange={setHoverNorm}
          />
        ) : (
        <div
          className="absolute inset-0 transition-transform duration-100 ease-out"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          {/* Procedural HiRISE Martian Satellite Terrain Base Layer (Zero External Dependencies) */}
          <canvas
            ref={baseTerrainCanvasRef}
            width={1280}
            height={720}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Bundled High-Res NASA Orbital Terrain Mosaic (Aligned 1:1 with Normalized Grid) */}
          {!imgFailed && (
            <img
              src={zone.imageUrl}
              alt={`${zone.name} orthographic satellite terrain`}
              draggable={false}
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-fill brightness-95 contrast-105"
            />
          )}

          {/* Subtle Dark Vignette for Telemetry Readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/25 pointer-events-none" />

          {/* Multi-Mission Telemetry Canvas Overlay */}
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            className="absolute inset-0 w-full h-full pointer-events-none"
          />

          {/* Vector Routes & Grid Overlay */}
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-[5]"
          >
            <defs>
              <radialGradient id="lidarClearGrad" cx="0%" cy="50%" r="100%">
                <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.34" />
                <stop offset="65%" stopColor="#2DD4BF" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#2DD4BF" stopOpacity="0.01" />
              </radialGradient>
              <radialGradient id="lidarHazardGrad" cx="0%" cy="50%" r="100%">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.4" />
                <stop offset="65%" stopColor="#F59E0B" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
              </radialGradient>
            </defs>
            {/* Subtle Coordinate Graticule */}
            <g stroke="rgba(148, 163, 184, 0.14)" strokeWidth="0.7">
              {[0.2, 0.4, 0.6, 0.8].map((x) => (
                <line key={`vx-${x}`} x1={x * svgW} y1={0} x2={x * svgW} y2={svgH} />
              ))}
              {[0.25, 0.5, 0.75].map((y) => (
                <line key={`vy-${y}`} x1={0} y1={y * svgH} x2={svgW} y2={y * svgH} />
              ))}
            </g>

            {/* Non-selected comparative routes (dashed reference lines) */}
            {(['safest', 'fastest', 'science'] as const)
              .filter((s) => s !== selectedStrategy)
              .map((s) => {
                const route = routes[s];
                const d = pointsToSvgPath(route.points, svgW, svgH);
                return (
                  <path
                    key={`alt-${s}`}
                    d={d}
                    fill="none"
                    stroke={ROUTE_COLORS[s]}
                    strokeOpacity={hazardAlert?.active ? 0.25 : 0.48}
                    strokeWidth={2}
                    strokeDasharray="6 6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

            {/* Selected Primary Route */}
            {(() => {
              const route = routes[selectedStrategy];
              const d = pointsToSvgPath(route.points, svgW, svgH);
              const compromised = Boolean(hazardAlert?.active);
              return (
                <g>
                  <path
                    d={d}
                    fill="none"
                    stroke="#020617"
                    strokeOpacity={compromised ? 0.35 : 0.75}
                    strokeWidth={6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={compromised ? '#EF4444' : ROUTE_COLORS[selectedStrategy]}
                    strokeOpacity={compromised ? 0.55 : 0.98}
                    strokeWidth={3.2}
                    strokeDasharray={compromised ? '7 6' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })()}

            {/* Emergency Shelter Re-Route Vector */}
            {hazardAlert?.active && emergencyRoute && (
              <g>
                <path
                  d={pointsToSvgPath(emergencyRoute.points, svgW, svgH)}
                  fill="none"
                  stroke="#020617"
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={pointsToSvgPath(emergencyRoute.points, svgW, svgH)}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth={3.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* Start Base Marker (Clean circular base marker only) */}
            <g transform={`translate(${startCoord.x * svgW}, ${startCoord.y * svgH})`}>
              <circle r={11} fill="#0B1120" stroke="#38BDF8" strokeWidth={2.2} />
              <rect x={-4} y={-4} width={8} height={8} fill="#38BDF8" rx={1} />
            </g>

            {/* Target Waypoint Marker */}
            <g transform={`translate(${targetCoord.x * svgW}, ${targetCoord.y * svgH})`}>
              <circle r={11} fill="#0B1120" stroke="#F59E0B" strokeWidth={2.2} />
              <circle r={4} fill="#F59E0B" />
              <text
                x={0}
                y={-16}
                textAnchor="middle"
                fill="#FEF3C7"
                fontSize="11"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                style={{ paintOrder: 'stroke', stroke: '#020617', strokeWidth: 3 }}
              >
                WAYPOINT
              </text>
            </g>

            {/* Always-Visible 6-Wheel SCOUT ROVER (Tracks, LiDAR Scan Cone & Mobile UHF Relay) */}
            {scoutRover && (
              <g>
                {/* Fading Dual Rocker-Bogie Tire Tracks in Martian Regolith */}
                {roverTrackSegments.map((seg, idx) => (
                  <g key={`rt-${idx}`} opacity={seg.opacity}>
                    <line
                      x1={seg.x1L}
                      y1={seg.y1L}
                      x2={seg.x2L}
                      y2={seg.y2L}
                      stroke="#0F172A"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={seg.x1L}
                      y1={seg.y1L}
                      x2={seg.x2L}
                      y2={seg.y2L}
                      stroke="#F59E0B"
                      strokeWidth={1.3}
                      strokeDasharray="2 2.2"
                    />
                    <line
                      x1={seg.x1R}
                      y1={seg.y1R}
                      x2={seg.x2R}
                      y2={seg.y2R}
                      stroke="#0F172A"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                    <line
                      x1={seg.x1R}
                      y1={seg.y1R}
                      x2={seg.x2R}
                      y2={seg.y2R}
                      stroke="#F59E0B"
                      strokeWidth={1.3}
                      strokeDasharray="2 2.2"
                    />
                  </g>
                ))}

                {/* Dynamic Mobile UHF Radio Relay Two-Hop Beam (Base <-> Scout Rover <-> EVA-1) */}
                {scoutRover.relayActive && (
                  <g>
                    <line
                      x1={startCoord.x * svgW}
                      y1={startCoord.y * svgH}
                      x2={scoutRover.x * svgW}
                      y2={scoutRover.y * svgH}
                      stroke="#34D399"
                      strokeWidth={1.8}
                      strokeDasharray="6 4"
                      strokeOpacity={0.85}
                    />
                    <line
                      x1={scoutRover.x * svgW}
                      y1={scoutRover.y * svgH}
                      x2={astronautPos.x * svgW}
                      y2={astronautPos.y * svgH}
                      stroke="#38BDF8"
                      strokeWidth={1.8}
                      strokeDasharray="5 3"
                      strokeOpacity={0.9}
                    />
                  </g>
                )}

                {/* Telemetry Sync Link Between EVA-1 and Scout Rover */}
                {!scoutRover.relayActive && (
                  <line
                    x1={astronautPos.x * svgW}
                    y1={astronautPos.y * svgH}
                    x2={scoutRover.x * svgW}
                    y2={scoutRover.y * svgH}
                    stroke={scoutRover.isClear ? '#2DD4BF' : '#F59E0B'}
                    strokeWidth={1.4}
                    strokeDasharray="3 3"
                    strokeOpacity={scoutRover.active || driveRoverActive ? 0.85 : 0.45}
                  />
                )}

                <g transform={`translate(${scoutRover.x * svgW}, ${scoutRover.y * svgH})`}>
                  {/* Active Mobile UHF Relay Mast Ring */}
                  {scoutRover.relayActive && (
                    <g>
                      <circle
                        r={26}
                        fill="none"
                        stroke="#34D399"
                        strokeOpacity={0.7}
                        strokeWidth={1.4}
                        strokeDasharray="4 3"
                      />
                      <circle
                        r={35}
                        fill="none"
                        stroke="#38BDF8"
                        strokeOpacity={0.38}
                        strokeWidth={1.1}
                      />
                    </g>
                  )}

                  {/* Forward Live LiDAR Obstacle-Scan Cone (Prominent in Drive & Sim modes) */}
                  {(driveRoverActive || scoutRover.active) && (
                    <g transform={`rotate(${(scoutRover.headingRad * 180) / Math.PI})`}>
                      <path
                        d="M 12 0 L 82 -31 A 86 86 0 0 1 82 31 Z"
                        fill={
                          scoutRover.isClear ? 'url(#lidarClearGrad)' : 'url(#lidarHazardGrad)'
                        }
                        stroke={
                          scoutRover.isClear
                            ? 'rgba(34, 211, 238, 0.65)'
                            : 'rgba(245, 158, 11, 0.78)'
                        }
                        strokeWidth={0.95}
                      />
                      <path
                        d="M 35 -13 A 38 38 0 0 1 35 13"
                        fill="none"
                        stroke={scoutRover.isClear ? 'rgba(103, 232, 249, 0.55)' : 'rgba(251,191,36,0.65)'}
                        strokeWidth={0.8}
                      />
                      <path
                        d="M 58 -22 A 62 62 0 0 1 58 22"
                        fill="none"
                        stroke={scoutRover.isClear ? 'rgba(103, 232, 249, 0.42)' : 'rgba(251,191,36,0.52)'}
                        strokeWidth={0.8}
                      />
                      {[-18, -9, 0, 9, 18].map((deg) => {
                        const rad = (deg * Math.PI) / 180;
                        return (
                          <line
                            key={`ray-${deg}`}
                            x1={12}
                            y1={0}
                            x2={12 + Math.cos(rad) * 70}
                            y2={Math.sin(rad) * 70}
                            stroke={
                              scoutRover.isClear
                                ? 'rgba(165, 243, 252, 0.42)'
                                : 'rgba(253, 230, 138, 0.5)'
                            }
                            strokeWidth={0.75}
                          />
                        );
                      })}
                      <line
                        x1={12}
                        y1={0}
                        x2={84}
                        y2={0}
                        stroke={scoutRover.isClear ? '#22D3EE' : '#FBBF24'}
                        strokeWidth={1.6}
                        strokeOpacity={0.95}
                      >
                        <animateTransform
                          attributeName="transform"
                          type="rotate"
                          values="-21;21;-21"
                          dur="2.2s"
                          repeatCount="indefinite"
                        />
                      </line>
                    </g>
                  )}

                  {/* Standby Forward Cyan LiDAR Beam next to Start Base */}
                  {!driveRoverActive && !scoutRover.active && (
                    <g transform={`rotate(${(scoutRover.headingRad * 180) / Math.PI})`}>
                      <path
                        d="M 12 0 L 66 -22 A 68 68 0 0 1 66 22 Z"
                        fill="url(#lidarClearGrad)"
                        fillOpacity={0.72}
                        stroke="rgba(34, 211, 238, 0.55)"
                        strokeWidth={0.9}
                      />
                      <path
                        d="M 42 -14 A 44 44 0 0 1 42 14"
                        fill="none"
                        stroke="rgba(103, 232, 249, 0.4)"
                        strokeWidth={0.75}
                        strokeDasharray="2 2"
                      />
                    </g>
                  )}
                </g>
              </g>
            )}

            {/* Dual-Astronaut Buddy Link & EVA-2 (Science Specialist) Marker */}
            {eva2Pos && (
              <g>
                <line
                  x1={astronautPos.x * svgW}
                  y1={astronautPos.y * svgH}
                  x2={eva2Pos.x * svgW}
                  y2={eva2Pos.y * svgH}
                  stroke={
                    umbilicalShared
                      ? '#34D399'
                      : separationMeters > 100
                      ? '#F59E0B'
                      : 'rgba(167, 139, 250, 0.72)'
                  }
                  strokeWidth={umbilicalShared ? 2.4 : separationMeters > 100 ? 2 : 1.3}
                  strokeDasharray={umbilicalShared ? undefined : '4 3'}
                />

                <g transform={`translate(${eva2Pos.x * svgW}, ${eva2Pos.y * svgH})`}>
                  <g transform={`rotate(${(eva2HeadingRad * 180) / Math.PI})`}>
                    <path
                      d="M 0 0 L 20 -8 L 20 8 Z"
                      fill="rgba(167, 139, 250, 0.28)"
                    />
                  </g>
                  <circle
                    r={8.5}
                    fill={separationMeters > 100 ? '#F59E0B' : '#A78BFA'}
                    stroke="#020617"
                    strokeWidth={2.2}
                  />
                  <circle r={3} fill="#FFFFFF" />
                </g>
              </g>
            )}

            {/* Live Astronaut EVA-1 Marker (Commander) */}
            <g transform={`translate(${astronautPos.x * svgW}, ${astronautPos.y * svgH})`}>
              {/* Directional Heading Cone */}
              <g transform={`rotate(${(astronautHeadingRad * 180) / Math.PI})`}>
                <path
                  d="M 0 0 L 26 -11 L 26 11 Z"
                  fill={hazardAlert?.active ? 'rgba(245,158,11,0.32)' : 'rgba(6,182,212,0.30)'}
                />
              </g>
              <circle
                r={10}
                fill={hazardAlert?.active ? '#F59E0B' : '#06B6D4'}
                stroke="#020617"
                strokeWidth={2.5}
              />
              <circle r={3.5} fill="#FFFFFF" />
            </g>
          </svg>

          {/* Compact 3D Metallic NASA Perseverance Scout Rover (Three.js Transparent WebGL Overlay) */}
          {scoutRover && (
            <Rover3DOverlay
              x={scoutRover.x}
              y={scoutRover.y}
              headingRad={scoutRover.headingRad}
              pitchDeg={scoutRover.pitchDeg}
              rollDeg={scoutRover.rollDeg}
              isMoving={Boolean(scoutRover.isMoving || (scoutRover.active && isSimulating))}
              isClear={scoutRover.isClear}
              relayActive={scoutRover.relayActive}
            />
          )}

          {/* Non-Overlapping Label Badges Layer (Rendered Above 3D Rover Overlay) */}
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-[9]"
          >
            {scoutRover && labelLayout.roverPlace && (
              <g transform={`translate(${labelLayout.roverPlace.x}, ${labelLayout.roverPlace.y})`}>
                <rect
                  x={-labelLayout.roverPlace.width / 2}
                  y={-9.5}
                  width={labelLayout.roverPlace.width}
                  height={15}
                  rx={4}
                  fill="rgba(2, 6, 23, 0.94)"
                  stroke={
                    scoutRover.relayActive
                      ? 'rgba(52, 211, 153, 0.85)'
                      : driveRoverActive
                      ? 'rgba(34, 211, 238, 0.9)'
                      : 'rgba(45, 212, 191, 0.68)'
                  }
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={1.2}
                  textAnchor="middle"
                  fill={
                    scoutRover.relayActive
                      ? '#6EE7B7'
                      : scoutRover.isClear
                      ? '#A5F3FC'
                      : '#FDE68A'
                  }
                  fontSize="8.8"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {labelLayout.roverPlace.text}
                </text>
              </g>
            )}

            {eva2Pos && labelLayout.eva2Place && (
              <g transform={`translate(${labelLayout.eva2Place.x}, ${labelLayout.eva2Place.y})`}>
                <rect
                  x={-22}
                  y={-7.5}
                  width={44}
                  height={13}
                  rx={3.5}
                  fill="rgba(2, 6, 23, 0.94)"
                  stroke={
                    separationMeters > 100
                      ? 'rgba(245,158,11,0.8)'
                      : 'rgba(167,139,250,0.65)'
                  }
                  strokeWidth={0.9}
                />
                <text
                  x={0}
                  y={2}
                  textAnchor="middle"
                  fill={separationMeters > 100 ? '#FDE68A' : '#EDE9FE'}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  EVA-2
                </text>
              </g>
            )}

            <g transform={`translate(${labelLayout.eva1Place.x}, ${labelLayout.eva1Place.y})`}>
              <rect
                x={-labelLayout.eva1W / 2}
                y={-8.5}
                width={labelLayout.eva1W}
                height={14.5}
                rx={3.8}
                fill="rgba(2, 6, 23, 0.94)"
                stroke={
                  hazardAlert?.active
                    ? 'rgba(245, 158, 11, 0.85)'
                    : 'rgba(34, 211, 238, 0.82)'
                }
                strokeWidth={1}
              />
              <text
                x={0}
                y={2}
                textAnchor="middle"
                fill={hazardAlert?.active ? '#FDE68A' : '#FFFFFF'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {labelLayout.eva1Text}
              </text>
            </g>
          </svg>

          {/* Interactive Science & Ice Target Markers (Perseverance Layer) */}
          {activeLayers.science &&
            zone.scienceTargets.map((target) => {
              const isIce = target.kind === 'water_ice';
              const isSelected =
                selectedPoi?.kind === 'science' && selectedPoi.data.id === target.id;
              const isCollected = collectedSamples.some((s) => s.targetId === target.id);
              return (
                <button
                  key={target.id}
                  type="button"
                  data-poi="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPoiPing?.();
                    setSelectedPoi({ kind: 'science', data: target });
                  }}
                  style={{
                    left: `${target.x * 100}%`,
                    top: `${target.y * 100}%`,
                  }}
                  title={`${target.name} (${target.instrument})`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 group flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono transition-transform cursor-pointer ${
                    isSelected
                      ? 'bg-slate-950/95 border-white text-white scale-105 z-20'
                      : isCollected
                      ? 'bg-emerald-950/92 border-emerald-400/90 text-emerald-100 hover:scale-105 z-10'
                      : isIce
                      ? 'bg-sky-950/90 border-sky-400/80 text-sky-100 hover:scale-105 z-10'
                      : 'bg-violet-950/90 border-violet-400/80 text-violet-100 hover:scale-105 z-10'
                  }`}
                >
                  {isIce ? (
                    <Snowflake className="w-3 h-3 text-sky-300 shrink-0" />
                  ) : (
                    <FlaskConical className="w-3 h-3 text-violet-300 shrink-0" />
                  )}
                  <span className="whitespace-nowrap font-medium">
                    {target.name.split(' ').slice(0, 2).join(' ')}
                  </span>
                  {isCollected && (
                    <span className="text-emerald-300 font-bold text-[10px]">✓</span>
                  )}
                </button>
              );
            })}

          {/* Interactive Lava-Tube Shelter Markers */}
          {showShelters &&
            zone.shelters.map((shelter) => {
              const isEmergencyDest =
                hazardAlert?.active && emergencyRoute?.targetShelter?.id === shelter.id;
              const isSelected =
                selectedPoi?.kind === 'shelter' && selectedPoi.data.id === shelter.id;
              return (
                <button
                  key={shelter.id}
                  type="button"
                  data-poi="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPoiPing?.();
                    setSelectedPoi({ kind: 'shelter', data: shelter });
                  }}
                  style={{
                    left: `${shelter.x * 100}%`,
                    top: `${shelter.y * 100}%`,
                  }}
                  title={`${shelter.name} (${(shelter.shieldingFactor * 100).toFixed(0)}% shielding)`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono transition-transform cursor-pointer ${
                    isEmergencyDest
                      ? 'bg-emerald-950/95 border-amber-400 text-amber-200 scale-105 z-20'
                      : isSelected
                      ? 'bg-slate-950/95 border-emerald-300 text-white z-20'
                      : 'bg-emerald-950/90 border-emerald-500/80 text-emerald-100 hover:scale-105 z-10'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="whitespace-nowrap font-medium">{shelter.name}</span>
                </button>
              );
            })}
          {/* Clickable Hit Area Over 3D Scout Rover to Inspect Real NASA Perseverance Photos */}
          {scoutRover && (
            <button
              type="button"
              data-poi="true"
              onClick={(e) => {
                e.stopPropagation();
                onPoiPing?.();
                setSelectedPoi({ kind: 'rover' });
              }}
              style={{
                left: `${scoutRover.x * 100}%`,
                top: `${scoutRover.y * 100}%`,
              }}
              title="Inspect Perseverance Scout Rover & Live NASA Photos"
              aria-label="Inspect Perseverance Scout Rover and Live NASA Photos"
              className="absolute -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full z-[11] bg-transparent hover:ring-2 hover:ring-teal-400/60 transition-all cursor-pointer"
            />
          )}
        </div>
        )}

        {/* Subtle Optical Reticle Corner Brackets */}
        <div className="pointer-events-none absolute top-2 left-2 w-3 h-3 border-t border-l border-sky-400/45" />
        <div className="pointer-events-none absolute top-2 right-2 w-3 h-3 border-t border-r border-sky-400/45" />
        <div className="pointer-events-none absolute bottom-2 left-2 w-3 h-3 border-b border-l border-orange-400/45" />
        <div className="pointer-events-none absolute bottom-2 right-2 w-3 h-3 border-b border-r border-orange-400/45" />

        {/* Top-Left Map Canvas HUD Stack (Click Mode + Visor Suit Pressure) */}
        <div className="absolute top-2.5 left-2.5 sm:top-3.5 sm:left-3.5 pointer-events-none flex flex-col items-start gap-1.5 z-20">
          <div className="flex items-center gap-1.5 sm:gap-2 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded border border-slate-700/80 text-[10px] sm:text-[11px] font-mono text-slate-200 bg-[#060910]/94">
            <Crosshair className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-sky-400" />
            <span>
              {clickMode === 'set_start'
                ? 'Tap terrain to place Start Base'
                : clickMode === 'set_target'
                ? 'Tap terrain to place Waypoint'
                : viewMode === '3d'
                ? 'Drag to orbit · Scroll to zoom'
                : 'Hover to probe · Tap POI'}
            </span>
          </div>

          {visorHudActive && (
            <div className="px-2.5 py-1 rounded border border-sky-400/30 font-mono tabular-nums text-[10px] sm:text-[11px] text-sky-200 leading-tight shadow-[0_4px_14px_rgba(0,0,0,0.65)] bg-[#030712]/94">
              <div>
                Suit Pressure: <span className="text-emerald-300 font-semibold">4.3 PSI</span>
              </div>
              <div className="text-slate-300/90 text-[9.5px] sm:text-[10px]">
                O₂ Reserve: <span className="text-sky-300">{remainingO2Pct.toFixed(1)}%</span>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right Map Canvas Visor HUD (Heart Rate / Metabolic) */}
        {visorHudActive && (
          <div className="absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 pointer-events-none z-20 px-2.5 py-1 rounded border border-sky-400/30 font-mono tabular-nums text-[10px] sm:text-[11px] text-sky-200 text-right leading-tight shadow-[0_4px_14px_rgba(0,0,0,0.65)] bg-[#030712]/94">
            <div>
              Heart Rate: <span className="text-orange-300 font-semibold">{heartRateBpm} BPM</span>
            </div>
            <div className="text-slate-300/90 text-[9.5px] sm:text-[10px]">
              Metabolic: <span className="text-emerald-300">{metabolicKcalHr} kcal/h</span>
            </div>
          </div>
        )}

        {/* Bottom-Right Map Corner: Mini D-Pad + Compact ROVER HAZCAM (when DRIVE ROVER active) + Core Sample Action */}
        <div className="absolute right-2.5 sm:right-3.5 bottom-2.5 sm:bottom-3.5 z-25 flex items-end gap-2 pointer-events-none">
          {/* On-Screen Mini D-Pad for Manual Scout Rover Driving */}
          {driveRoverActive && onSetDriveInput && (
            <div
              data-poi="true"
              className="pointer-events-auto flex flex-col items-center gap-1 px-2 py-1.5 rounded-md border border-teal-400/55 shadow-[0_6px_20px_rgba(0,0,0,0.75)] select-none bg-[#050A14]/94"
            >
              <div className="text-[8.5px] font-mono text-teal-300 font-semibold tracking-wider">
                WASD / D-PAD
              </div>
              <div className="grid grid-cols-3 gap-1">
                <span />
                <button
                  type="button"
                  data-poi="true"
                  aria-label="Drive Rover North"
                  onPointerDown={() => onSetDriveInput({ x: 0, y: -1 })}
                  onPointerUp={() => onSetDriveInput(null)}
                  onPointerLeave={() => onSetDriveInput(null)}
                  onPointerCancel={() => onSetDriveInput(null)}
                  className="w-6.5 h-6.5 rounded bg-slate-800/90 hover:bg-teal-600/50 active:bg-teal-500/70 border border-teal-400/40 flex items-center justify-center text-teal-200 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <span />
                <button
                  type="button"
                  data-poi="true"
                  aria-label="Drive Rover West"
                  onPointerDown={() => onSetDriveInput({ x: -1, y: 0 })}
                  onPointerUp={() => onSetDriveInput(null)}
                  onPointerLeave={() => onSetDriveInput(null)}
                  onPointerCancel={() => onSetDriveInput(null)}
                  className="w-6.5 h-6.5 rounded bg-slate-800/90 hover:bg-teal-600/50 active:bg-teal-500/70 border border-teal-400/40 flex items-center justify-center text-teal-200 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-poi="true"
                  aria-label="Drive Rover South"
                  onPointerDown={() => onSetDriveInput({ x: 0, y: 1 })}
                  onPointerUp={() => onSetDriveInput(null)}
                  onPointerLeave={() => onSetDriveInput(null)}
                  onPointerCancel={() => onSetDriveInput(null)}
                  className="w-6.5 h-6.5 rounded bg-slate-800/90 hover:bg-teal-600/50 active:bg-teal-500/70 border border-teal-400/40 flex items-center justify-center text-teal-200 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-poi="true"
                  aria-label="Drive Rover East"
                  onPointerDown={() => onSetDriveInput({ x: 1, y: 0 })}
                  onPointerUp={() => onSetDriveInput(null)}
                  onPointerLeave={() => onSetDriveInput(null)}
                  onPointerCancel={() => onSetDriveInput(null)}
                  className="w-6.5 h-6.5 rounded bg-slate-800/90 hover:bg-teal-600/50 active:bg-teal-500/70 border border-teal-400/40 flex items-center justify-center text-teal-200 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col items-end gap-1.5">
            {nearbySciencePoi && onCollectSample && (
              <button
                type="button"
                data-poi="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onCollectSample(nearbySciencePoi);
                }}
                className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-violet-950/95 hover:bg-violet-900 border border-violet-400/80 shadow-[0_0_20px_rgba(167,139,250,0.4)] text-violet-100 hover:text-white font-mono text-[10px] sm:text-[10.5px] font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                <FlaskConical className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                <span>Collect Core Sample (PIXL/SHERLOC Scan) · +2.5 kg</span>
              </button>
            )}

            {scoutRover && driveRoverActive && activeRoverPhoto && (
              <div className="pointer-events-auto w-[210px] sm:w-[236px] p-2 rounded-md border border-teal-400/50 shadow-[0_6px_22px_rgba(0,0,0,0.78)] font-mono tabular-nums text-[9.5px] leading-snug bg-[#050A14]/95">
                <div className="flex items-center justify-between gap-1.5 pb-1 mb-1.5 border-b border-slate-700/60">
                  <span className="font-display font-bold text-[9.5px] tracking-wider text-teal-300 flex items-center gap-1">
                    <Camera className="w-3 h-3 text-teal-300 shrink-0" />
                    ROVER HAZCAM
                  </span>
                  <div className="flex items-center gap-1">
                    <span
                      className={
                        roverFeedStatus === 'live'
                          ? 'text-emerald-300 font-semibold text-[8.5px]'
                          : 'text-amber-300 font-semibold text-[8.5px]'
                      }
                    >
                      {roverFeedStatus === 'live' ? 'NASA LIVE' : 'JPL CAM'}
                    </span>
                    <button
                      type="button"
                      data-poi="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRoverPhotoIdx(
                          (idx) => (idx - 1 + availableRoverPhotos.length) % availableRoverPhotos.length
                        );
                      }}
                      aria-label="Previous NASA rover photo"
                      className="p-0.5 rounded bg-slate-800/90 hover:bg-teal-700/70 text-slate-200 cursor-pointer"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      data-poi="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRoverPhotoIdx((idx) => (idx + 1) % availableRoverPhotos.length);
                      }}
                      aria-label="Next NASA rover photo"
                      className="p-0.5 rounded bg-slate-800/90 hover:bg-teal-700/70 text-slate-200 cursor-pointer"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Real NASA Perseverance Mars Surface Photo + Horizon Tilt Reticle */}
                <div className="relative h-24 w-full rounded overflow-hidden border border-slate-700/80 mb-1.5 bg-[#1B0D09]">
                  {!failedRoverPhotoIds[activeRoverPhoto.id] ? (
                    <img
                      src={activeRoverPhoto.imgSrc}
                      alt={`Perseverance ${activeRoverPhoto.cameraName} Sol ${activeRoverPhoto.sol}`}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedRoverPhotoIds((prev) => ({
                          ...prev,
                          [activeRoverPhoto.id]: true,
                        }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <svg
                      viewBox="0 0 200 64"
                      preserveAspectRatio="none"
                      className="w-full h-full block"
                    >
                      <defs>
                        <linearGradient id="hazcamSky" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#3D1C12" />
                          <stop offset="55%" stopColor="#8F4A2B" />
                          <stop offset="100%" stopColor="#D38552" />
                        </linearGradient>
                        <linearGradient id="hazcamGround" x1="0%" y1="0%" x2="0%" y2="100%">
                          <stop offset="0%" stopColor="#9A4E2E" />
                          <stop offset="50%" stopColor="#6E311B" />
                          <stop offset="100%" stopColor="#3B170D" />
                        </linearGradient>
                      </defs>
                      <g
                        transform={`translate(100, 32) rotate(${(-scoutRover.rollDeg * 0.85).toFixed(2)}) translate(-100, ${(
                          -32 +
                          scoutRover.pitchDeg * 0.55
                        ).toFixed(2)})`}
                      >
                        <rect x={-30} y={-30} width={260} height={64} fill="url(#hazcamSky)" />
                        <path
                          d="M -30 34 L 18 28 L 44 31 L 78 24 L 116 29 L 154 25 L 184 30 L 230 27 L 230 42 L -30 42 Z"
                          fill="#5C2B1A"
                          opacity={0.78}
                        />
                        <rect x={-30} y={32} width={260} height={58} fill="url(#hazcamGround)" />
                        <path
                          d="M 54 64 L 84 35 M 146 64 L 116 35"
                          stroke="#2B1009"
                          strokeWidth={4}
                          strokeDasharray="3 2"
                          opacity={0.55}
                        />
                      </g>
                    </svg>
                  )}

                  {/* Optical Reticle Overlay */}
                  <div className="pointer-events-none absolute inset-0 border border-teal-400/25">
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-[1px] bg-cyan-200/65" />
                    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[1px] h-3 bg-cyan-200/65" />
                  </div>

                  <div className="absolute top-1 left-1 right-1 flex items-center justify-between gap-1 pointer-events-none text-[8px] font-mono">
                    <span className="px-1 py-0.5 rounded bg-black/75 text-amber-200 font-semibold truncate">
                      SOL {activeRoverPhoto.sol} · {activeRoverPhoto.cameraName}
                    </span>
                    <span className="px-1 py-0.5 rounded bg-black/75 text-slate-200 shrink-0">
                      {activeRoverPhoto.earthDate}
                    </span>
                  </div>
                  <div
                    className={`absolute bottom-1 right-1 text-[8px] font-mono font-bold px-1 rounded bg-black/75 ${
                      scoutRover.isClear ? 'text-teal-300' : 'text-amber-300'
                    }`}
                  >
                    {scoutRover.isClear ? 'TERRAIN CLR' : 'SLOPE WARN'}
                  </div>
                </div>

                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">Wheel Slip</span>
                  <span
                    className={
                      scoutRover.wheelSlipPct >= 14
                        ? 'text-amber-300 font-semibold'
                        : 'text-teal-300 font-semibold'
                    }
                  >
                    {scoutRover.wheelSlipPct.toFixed(1)}%
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">Pitch / Roll</span>
                  <span className="text-sky-200 font-semibold">
                    {scoutRover.pitchDeg >= 0
                      ? `+${scoutRover.pitchDeg.toFixed(1)}`
                      : scoutRover.pitchDeg.toFixed(1)}
                    ° /{' '}
                    {scoutRover.rollDeg >= 0
                      ? `+${scoutRover.rollDeg.toFixed(1)}`
                      : scoutRover.rollDeg.toFixed(1)}
                    °
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="text-slate-400">UHF Relay</span>
                  <span
                    className={
                      scoutRover.relayActive
                        ? 'text-emerald-300 font-bold'
                        : scoutRover.relayModeLabel === 'RELAY NEEDED'
                        ? 'text-amber-300 font-semibold'
                        : 'text-sky-300'
                    }
                  >
                    {scoutRover.relayModeLabel}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Live Terrain Crosshair Probe HUD (Bottom-Left) */}
        {hoverTelemetry && (
          <div className="absolute left-2.5 right-2.5 sm:right-auto sm:left-3.5 bottom-2.5 sm:bottom-3.5 pointer-events-none flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-0.5 sm:gap-y-1 px-2 sm:px-3 py-1 sm:py-1.5 rounded border border-slate-700/85 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-200 bg-[#060910]/95">
            <span className="text-sky-300">
              {hoverTelemetry.latFormatted}, {hoverTelemetry.lonFormatted}
            </span>
            <span className="text-slate-600" aria-hidden="true">|</span>
            <span>Elev {hoverTelemetry.elevationM} m</span>
            <span className="text-slate-600" aria-hidden="true">|</span>
            <span
              className={
                hoverTelemetry.slopeDeg > SUIT_STEEP_SLOPE_THRESHOLD_DEG
                  ? 'text-rose-400 font-semibold'
                  : hoverTelemetry.slopeDeg > 18
                  ? 'text-orange-300'
                  : 'text-emerald-300'
              }
            >
              Slope {hoverTelemetry.slopeDeg.toFixed(1)}°
              {hoverTelemetry.slopeDeg > SUIT_STEEP_SLOPE_THRESHOLD_DEG
                ? ' (UNSAFE >25°)'
                : ''}
            </span>
            <span className="text-slate-600" aria-hidden="true">|</span>
            <span>Wind {hoverTelemetry.windSpeedMs.toFixed(1)} m/s</span>
            <span className="text-slate-600" aria-hidden="true">|</span>
            <span>Rad {hoverTelemetry.radiationMsVPerHr.toFixed(3)} mSv/h</span>
          </div>
        )}

        {/* Selected Science Target / Shelter / Perseverance Rover Popover */}
        {selectedPoi && (
          <div className="absolute top-3.5 right-3.5 w-[calc(100%-1.75rem)] sm:w-80 p-3.5 rounded-lg bg-[#0A0F19]/96 border border-slate-700 text-xs shadow-xl z-30">
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                {selectedPoi.kind === 'rover' ? (
                  <Bot className="w-4 h-4 text-teal-400 shrink-0" />
                ) : selectedPoi.kind === 'science' ? (
                  selectedPoi.data.kind === 'water_ice' ? (
                    <Snowflake className="w-4 h-4 text-sky-400 shrink-0" />
                  ) : (
                    <FlaskConical className="w-4 h-4 text-violet-400 shrink-0" />
                  )
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span>
                  {selectedPoi.kind === 'rover'
                    ? 'Scout Rover · Perseverance Cam'
                    : selectedPoi.data.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoi(null)}
                className="text-slate-400 hover:text-white px-1 cursor-pointer"
                aria-label="Close site details"
              >
                ✕
              </button>
            </div>

            {selectedPoi.kind === 'rover' ? (
              <div className="space-y-2 text-slate-300">
                {activeRoverPhoto && (
                  <div className="rounded overflow-hidden border border-teal-400/45 bg-[#120A07]">
                    <div className="relative h-28 w-full">
                      {!failedRoverPhotoIds[activeRoverPhoto.id] ? (
                        <img
                          src={activeRoverPhoto.imgSrc}
                          alt={`Perseverance ${activeRoverPhoto.cameraName} Sol ${activeRoverPhoto.sol}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedRoverPhotoIds((prev) => ({
                              ...prev,
                              [activeRoverPhoto.id]: true,
                            }))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#5A2919] to-[#230E09] font-mono text-[10px] text-amber-200">
                          NASA JPL · Sol {activeRoverPhoto.sol} · {activeRoverPhoto.cameraName}
                        </div>
                      )}
                      <div className="absolute top-1 left-1 right-1 flex items-center justify-between gap-1 font-mono text-[9px]">
                        <span className="px-1.5 py-0.5 rounded bg-black/80 text-teal-200 font-semibold">
                          SOL {activeRoverPhoto.sol} · {activeRoverPhoto.cameraName}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-black/80 text-slate-200">
                          {activeRoverPhoto.earthDate}
                        </span>
                      </div>
                    </div>
                    <div className="px-2 py-1.5 flex items-center justify-between gap-2 bg-[#070B13] border-t border-slate-800">
                      <span className="text-[10.5px] text-slate-300 leading-tight line-clamp-2">
                        {activeRoverPhoto.caption}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setRoverPhotoIdx(
                              (idx) =>
                                (idx - 1 + availableRoverPhotos.length) %
                                availableRoverPhotos.length
                            )
                          }
                          className="p-1 rounded bg-slate-800 hover:bg-teal-700/70 text-slate-200 cursor-pointer"
                          aria-label="Previous Rover Photo"
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRoverPhotoIdx((idx) => (idx + 1) % availableRoverPhotos.length)
                          }
                          className="p-1 rounded bg-slate-800 hover:bg-teal-700/70 text-slate-200 cursor-pointer"
                          aria-label="Next Rover Photo"
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {scoutRover && (
                  <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums text-[10px] bg-[#060910] p-1.5 rounded border border-slate-800">
                    <div>
                      <span className="text-slate-500 block text-[9px]">Wheel Slip</span>
                      <span className="text-teal-300 font-semibold">
                        {scoutRover.wheelSlipPct.toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px]">Tilt P/R</span>
                      <span className="text-sky-200 font-semibold">
                        {scoutRover.pitchDeg.toFixed(1)}°/{scoutRover.rollDeg.toFixed(1)}°
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px]">UHF Relay</span>
                      <span className="text-emerald-300 font-semibold truncate">
                        {scoutRover.relayActive ? 'LOCKED' : 'STANDBY'}
                      </span>
                    </div>
                  </div>
                )}

                {onToggleDriveRover && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleDriveRover();
                      setSelectedPoi(null);
                    }}
                    className="w-full py-1.5 px-3 rounded bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs transition-colors cursor-pointer"
                  >
                    {driveRoverActive ? 'Exit Manual Rover Drive' : 'Drive Scout Rover (WASD)'}
                  </button>
                )}
              </div>
            ) : selectedPoi.kind === 'science' ? (() => {
              const sciTarget = selectedPoi.data;
              const collected = collectedSamples.find((s) => s.targetId === sciTarget.id);
              const distNorm = Math.hypot(
                astronautPos.x - sciTarget.x,
                astronautPos.y - sciTarget.y
              );
              const inScanRange = distNorm <= 0.14;
              const geo = normToMarsLatLon(zone, sciTarget);
              const cell = sampleCellAt(zone, sciTarget, hazardAlert);
              const targetPhotoIdx =
                sciTarget.id
                  .split('')
                  .reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % availableRoverPhotos.length;
              const targetPhoto = availableRoverPhotos[targetPhotoIdx] ?? activeRoverPhoto;

              return (
                <div className="space-y-1.5 text-slate-300">
                  <div className="text-[11px] font-mono text-sky-300">
                    {sciTarget.instrument} · {sciTarget.priority} Priority
                  </div>
                  <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#060910] border border-slate-800 font-mono tabular-nums text-[10px] text-slate-300">
                    <span>
                      {geo.latFormatted}, {geo.lonFormatted}
                    </span>
                    <span className="text-amber-300">Elev {cell.elevationM} m</span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{sciTarget.composition}</p>

                  {targetPhoto && (
                    <div className="rounded overflow-hidden border border-slate-700/80 bg-[#120A07]">
                      <div className="relative h-20 w-full">
                        {!failedRoverPhotoIds[targetPhoto.id] ? (
                          <img
                            src={targetPhoto.imgSrc}
                            alt={`Perseverance ${targetPhoto.cameraName} Sol ${targetPhoto.sol}`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedRoverPhotoIds((prev) => ({
                                ...prev,
                                [targetPhoto.id]: true,
                              }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#5A2919] to-[#230E09] font-mono text-[9.5px] text-amber-200">
                            NASA JPL · Sol {targetPhoto.sol} · {targetPhoto.cameraName}
                          </div>
                        )}
                        <div className="absolute bottom-1 left-1 right-1 flex items-center justify-between gap-1 font-mono text-[8.5px]">
                          <span className="px-1 py-0.5 rounded bg-black/80 text-amber-200 font-semibold">
                            SOL {targetPhoto.sol} · {targetPhoto.cameraName}
                          </span>
                          <span className="px-1 py-0.5 rounded bg-black/80 text-slate-200">
                            {targetPhoto.earthDate}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {collected ? (
                    <div className="p-2 rounded bg-emerald-950/70 border border-emerald-500/45 text-[11px] font-mono space-y-0.5">
                      <div className="text-emerald-300 font-semibold">
                        ✓ Core Sample Logged (+{collected.massKg.toFixed(1)} kg)
                      </div>
                      <div className="text-slate-200">{collected.biosignatureReading}</div>
                    </div>
                  ) : (
                    onCollectSample &&
                    inScanRange && (
                      <button
                        type="button"
                        onClick={() => onCollectSample(sciTarget)}
                        className="mt-1.5 w-full py-1.5 px-3 rounded bg-violet-600 hover:bg-violet-500 text-white font-semibold text-xs transition-colors cursor-pointer"
                      >
                        Collect Core Sample (PIXL/SHERLOC Scan)
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSelectTargetFromPoi({
                        x: sciTarget.x,
                        y: sciTarget.y,
                      });
                      setSelectedPoi(null);
                    }}
                    className="mt-1.5 w-full py-1.5 px-3 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium text-xs transition-colors cursor-pointer"
                  >
                    Set as Target Waypoint
                  </button>
                </div>
              );
            })() : (
              <div className="space-y-1.5 text-slate-300">
                <div className="text-[11px] font-mono tabular-nums text-emerald-300">
                  {(selectedPoi.data.shieldingFactor * 100).toFixed(0)}% Radiation Shielding ·{' '}
                  {selectedPoi.data.depthMeters} m Basalt Cover
                </div>
                <p className="text-slate-400">
                  Pressurized EVA refuge capacity: {selectedPoi.data.capacityAstronauts}{' '}
                  astronauts.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTargetFromPoi({
                      x: selectedPoi.data.x,
                      y: selectedPoi.data.y,
                    });
                    setSelectedPoi(null);
                  }}
                  className="mt-2 w-full py-1.5 px-3 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition-colors cursor-pointer"
                >
                  Route to Shelter
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact Docked Live Status & Execution Bar */}
      {liveStatusStrip && (
        <div
          data-poi="true"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 px-2 sm:px-3 py-1 bg-[#070C17]/95 border-t border-sky-500/20 shrink-0"
        >
          <div className="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 font-mono tabular-nums text-[10px] sm:text-[11px] w-full sm:w-auto">
            <span className="flex items-center gap-1">
              <span className="text-slate-400">O₂</span>
              <strong
                className={
                  liveStatusStrip.o2Pct < 25 ? 'text-rose-400' : 'text-emerald-300'
                }
              >
                {liveStatusStrip.o2Pct.toFixed(1)}%
              </strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="flex items-center gap-1">
              <BatteryCharging className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="text-slate-400">PLSS</span>
              <strong
                className={
                  liveStatusStrip.batteryPct < 25 ? 'text-orange-400' : 'text-sky-300'
                }
              >
                {liveStatusStrip.batteryPct.toFixed(1)}%
              </strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="flex items-center gap-1">
              <Radio
                className={`w-3 h-3 shrink-0 ${
                  liveStatusStrip.uhfStatus === 'STRONG'
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              />
              <span className="text-slate-400">UHF:</span>
              <strong
                className={
                  liveStatusStrip.uhfStatus === 'STRONG'
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }
              >
                {liveStatusStrip.uhfLabel}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] sm:flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto shrink-0">
            <button
              type="button"
              data-poi="true"
              onClick={(e) => {
                e.stopPropagation();
                liveStatusStrip.onToggleSimulation();
              }}
              className="h-7 flex items-center justify-center gap-1 px-2.5 rounded-md bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 border border-sky-300/45 text-white font-display text-[10px] sm:text-[10.5px] font-bold tracking-wider transition-all whitespace-nowrap cursor-pointer"
            >
              {liveStatusStrip.isSimulating && !liveStatusStrip.isPaused ? (
                <>
                  <Pause className="w-3 h-3 shrink-0" />
                  <span>PAUSE EVA</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-current shrink-0" />
                  <span>{liveStatusStrip.isPaused ? 'RESUME EVA' : 'SIMULATE MISSION'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-poi="true"
              onClick={(e) => {
                e.stopPropagation();
                liveStatusStrip.onResetSimulation();
              }}
              aria-label="Reset mission simulation"
              title="Reset EVA & Scout Rover"
              className="h-7 w-7 rounded-md border border-slate-600/80 bg-slate-900/90 hover:border-sky-400 text-sky-200 hover:text-white transition-colors cursor-pointer flex items-center justify-center"
            >
              <RotateCcw className="w-3 h-3" />
            </button>

            <button
              type="button"
              data-poi="true"
              onClick={(e) => {
                e.stopPropagation();
                liveStatusStrip.onTriggerSolarStorm();
              }}
              className={`h-7 flex items-center justify-center gap-1 px-2.5 rounded-md border font-display text-[10px] sm:text-[10.5px] font-bold tracking-wider transition-all whitespace-nowrap cursor-pointer ${
                liveStatusStrip.hazardActive
                  ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-300/50 text-white'
                  : 'bg-gradient-to-r from-orange-600 to-rose-600 hover:from-orange-500 hover:to-rose-500 border-amber-300/45 text-white'
              }`}
            >
              {liveStatusStrip.hazardActive ? (
                <>
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span>CLEAR STORM</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>SOLAR STORM</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Compact Map Legend Footer */}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 px-2 sm:px-3 py-1 bg-[#0A0F19] border-t border-slate-800/90 text-[9.5px] sm:text-[10px] text-slate-400 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1.5 text-emerald-300/90">
            <span className="inline-block w-3 h-0.5 bg-emerald-400" />
            Safest
          </span>
          <span className="flex items-center gap-1.5 text-sky-300/90">
            <span className="inline-block w-3 h-0.5 bg-sky-400" />
            Fastest
          </span>
          <span className="flex items-center gap-1.5 text-violet-300/90">
            <span className="inline-block w-3 h-0.5 bg-violet-400" />
            Max Science
          </span>
          {activeLayers.topography && (
            <>
              <span className="flex items-center gap-1.5 text-rose-300">
                <Mountain className="w-3.5 h-3.5 text-rose-400" />
                Slope &gt;25° Suit Limit
              </span>
              <span className="flex items-center gap-1.5 text-amber-300">
                <Radio className="w-3.5 h-3.5 text-amber-400" />
                UHF RF Shadow
              </span>
            </>
          )}
          {activeLayers.weather && (
            <span className="flex items-center gap-1.5 text-orange-300">
              <Wind className="w-3.5 h-3.5 text-orange-400" />
              InSight Wind &amp; Dust Front
            </span>
          )}
          {activeLayers.radiation && (
            <span className="flex items-center gap-1.5 text-emerald-300">
              <Radiation className="w-3.5 h-3.5 text-amber-400" />
              RAD Zones &amp; Shelters
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">
          {zone.missionReference}
        </span>
      </div>
    </div>
  );
};
