import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Flame,
  FlaskConical,
  Map as MapIcon,
  Mic,
  MicOff,
  Monitor,
  Mountain,
  Pause,
  Play,
  Printer,
  Radiation,
  RotateCcw,
  Route,
  SatelliteDish,
  ScanEye,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { HelmetVisorOverlay } from './components/HelmetVisorOverlay';
import { LiveMarsIntelDrawer } from './components/LiveMarsIntelDrawer';
import { MarsMapCanvas } from './components/MarsMapCanvas';
import { MissionBriefModal } from './components/MissionBriefModal';
import {
  CALIBRATED_DONKI_FALLBACK,
  NasaDataSourcesDrawer,
} from './components/NasaDataSourcesDrawer';
import {
  PITCH_DURATION_MS,
  PitchCaptionBanner,
  formatMmSs,
} from './components/PitchCaptionBanner';
import { TelemetryAnalyticsView } from './components/TelemetryAnalyticsView';
import { TransparentLogo } from './components/TransparentLogo';
import {
  CURATED_PERSEVERANCE_PHOTOS,
  DEFAULT_PERSEVERANCE_STATS,
  fetchLatestPerseverancePhotos,
  type PerseveranceMissionStats,
  type PerseverancePhoto,
} from './utils/nasaMarsFeed';
import {
  LANDING_ZONE_LIST,
  LANDING_ZONES,
  MARS_GRAVITY_MS2,
  SUIT_STEEP_SLOPE_THRESHOLD_DEG,
} from './data/marsZones';
import type {
  CollectedSample,
  DonkiFlareEvent,
  LandingZoneId,
  LayerId,
  MapClickMode,
  NormalizedCoord,
  ScienceTarget,
} from './types/mars';
import {
  type HazardAlertState,
  computeEmergencyShelterRoute,
  computeUHFCommLinkLOS,
  computeUhfShadowGrid,
  findBestRoverRelayProgress,
  generateComparativeRoutes,
  interpolateAlongRoute,
  normToMarsLatLon,
  sampleCellAt,
} from './utils/pathfinding';
import {
  cancelAresSpeech,
  playKlaxonAlarm,
  playRadarPing,
  playTelemetryChirp,
  speakAresCallout,
} from './utils/missionAudio';
import {
  buildCollectedSample,
  computeDiurnalMarsState,
  computeRoverHazcamTelemetry,
  computeSamplePayloadImpact,
} from './utils/marsPhysics';
import {
  type PitchRecordingSession,
  startTabPitchCapture,
} from './utils/pitchRecorder';

export default function App() {
  const [zoneId, setZoneId] = useState<LandingZoneId>('jezero');
  const zone = LANDING_ZONES[zoneId];

  const [activeLayers, setActiveLayers] = useState<Record<LayerId, boolean>>({
    topography: true,
    weather: false,
    radiation: true,
    science: true,
  });

  const [clickMode, setClickMode] = useState<MapClickMode>('set_target');
  const [startCoord, setStartCoord] = useState<NormalizedCoord>(zone.defaultStart);
  const [targetCoord, setTargetCoord] = useState<NormalizedCoord>(zone.defaultTarget);
  const [selectedStrategy, setSelectedStrategy] = useState<'safest' | 'fastest' | 'science'>(
    'safest'
  );

  // Simulation & Emergency Alert state
  const [isSimulating, setIsSimulating] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [simSpeedMultiplier, setSimSpeedMultiplier] = useState<10 | 60 | 120>(60);
  const [progressRatio, setProgressRatio] = useState(0);
  const [usedO2BeforeDivert, setUsedO2BeforeDivert] = useState(0);
  const [usedBatteryBeforeDivert, setUsedBatteryBeforeDivert] = useState(0);
  const [elapsedMinBeforeDivert, setElapsedMinBeforeDivert] = useState(0);
  const [distanceBeforeDivertKm, setDistanceBeforeDivertKm] = useState(0);

  const [hazardAlert, setHazardAlert] = useState<HazardAlertState | null>(null);
  const [emergencyOrigin, setEmergencyOrigin] = useState<NormalizedCoord | null>(null);
  const [dataDrawerOpen, setDataDrawerOpen] = useState(false);
  const [marsIntelDrawerOpen, setMarsIntelDrawerOpen] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);
  const [exportConfirmed, setExportConfirmed] = useState(false);
  const [visorHudActive, setVisorHudActive] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [missionBriefOpen, setMissionBriefOpen] = useState(false);
  const [solBaseHours, setSolBaseHours] = useState<number>(13.5);
  const [eva2LagHold, setEva2LagHold] = useState(false);
  const [umbilicalShared, setUmbilicalShared] = useState(false);
  const [collectedSamples, setCollectedSamples] = useState<CollectedSample[]>([]);
  const [activeTab, setActiveTab] = useState<'tactical' | 'analytics'>('tactical');
  const [mobileNoticeDismissed, setMobileNoticeDismissed] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setSidebarOpen(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Always-visible Scout Rover & Manual DRIVE ROVER teleoperation state
  const [driveRoverActive, setDriveRoverActive] = useState(false);
  const [manualRoverPos, setManualRoverPos] = useState<NormalizedCoord | null>(null);
  const [manualRoverHeadingRad, setManualRoverHeadingRad] = useState<number | null>(null);
  const [manualRoverTrail, setManualRoverTrail] = useState<NormalizedCoord[]>([]);
  const [dpadDir, setDpadDir] = useState<{ x: number; y: number } | null>(null);
  const [isManualMoving, setIsManualMoving] = useState(false);
  const pressedKeysRef = useRef<Set<string>>(new Set());

  const [demoActive, setDemoActive] = useState(false);
  const [demoElapsedMs, setDemoElapsedMs] = useState(0);
  const demoStartTimeRef = useRef<number>(0);
  const triggeredDemoStepRef = useRef<number>(0);

  // 35-Second Automated NASA Pitch Video Recorder & Choreographed Showcase
  const [pitchActive, setPitchActive] = useState(false);
  const [pitchRecording, setPitchRecording] = useState(false);
  const [pitchElapsedMs, setPitchElapsedMs] = useState(0);
  const [pitchNotice, setPitchNotice] = useState<{
    kind: 'error' | 'saved';
    text: string;
    canFallbackPreview?: boolean;
  } | null>(null);
  const pitchSessionRef = useRef<PitchRecordingSession | null>(null);
  const pitchStartTimeRef = useRef<number>(0);
  const pitchStepRef = useRef<number>(0);
  const pitchRelayCoordRef = useRef<NormalizedCoord>({ x: 0.46, y: 0.27 });

  // Shared live NASA DONKI space weather feed
  const [donkiStatus, setDonkiStatus] = useState<'idle' | 'loading' | 'live' | 'cached'>('idle');
  const [donkiEvents, setDonkiEvents] = useState<DonkiFlareEvent[]>(CALIBRATED_DONKI_FALLBACK);

  const queryLiveDonki = useCallback(async () => {
    setDonkiStatus('loading');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);

    try {
      const end = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 30 * 86400 * 1000).toISOString().slice(0, 10);
      const res = await fetch(
        `https://api.nasa.gov/DONKI/FLR?startDate=${startDate}&endDate=${end}&api_key=DEMO_KEY`,
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error('DONKI request returned non-200');
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        const latest: DonkiFlareEvent[] = data.slice(-3).reverse().map((item) => ({
          flrID: String(item.flrID ?? 'FLR-LIVE'),
          classType: String(item.classType ?? 'C-Class'),
          beginTime: String(item.beginTime ?? '').replace('T', ' ').replace('Z', ' UTC'),
          sourceLocation: String(item.sourceLocation || 'Solar Disk'),
          note: String(item.note || 'Observed via NASA GOES/SDO space weather telemetry.'),
        }));
        setDonkiEvents(latest);
        setDonkiStatus('live');
      } else {
        setDonkiEvents(CALIBRATED_DONKI_FALLBACK);
        setDonkiStatus('cached');
      }
    } catch {
      clearTimeout(timeoutId);
      setDonkiEvents(CALIBRATED_DONKI_FALLBACK);
      setDonkiStatus('cached');
    }
  }, []);

  // Shared live NASA Mars 2020 Perseverance Rover Photos feed
  const [roverPhotosStatus, setRoverPhotosStatus] = useState<'idle' | 'loading' | 'live' | 'cached'>('idle');
  const [roverPhotos, setRoverPhotos] = useState<PerseverancePhoto[]>(CURATED_PERSEVERANCE_PHOTOS);
  const [roverStats, setRoverStats] = useState<PerseveranceMissionStats>(DEFAULT_PERSEVERANCE_STATS);

  const queryLivePerseverance = useCallback(async () => {
    setRoverPhotosStatus('loading');
    const result = await fetchLatestPerseverancePhotos();
    setRoverPhotos(result.photos);
    setRoverStats(result.stats);
    setRoverPhotosStatus(result.status);
  }, []);

  useEffect(() => {
    void queryLiveDonki();
    void queryLivePerseverance();
  }, [queryLiveDonki, queryLivePerseverance]);

  const handleSelectZone = (nextId: LandingZoneId) => {
    playRadarPing(soundEnabled);
    const nextZone = LANDING_ZONES[nextId];
    setZoneId(nextId);
    setStartCoord(nextZone.defaultStart);
    setTargetCoord(nextZone.defaultTarget);
    setIsSimulating(false);
    setIsPaused(false);
    setProgressRatio(0);
    setHazardAlert(null);
    setEmergencyOrigin(null);
    setUsedO2BeforeDivert(0);
    setUsedBatteryBeforeDivert(0);
    setElapsedMinBeforeDivert(0);
    setDistanceBeforeDivertKm(0);
    setCollectedSamples([]);
    setUmbilicalShared(false);
    setEva2LagHold(false);
    setDriveRoverActive(false);
    setManualRoverPos(null);
    setManualRoverHeadingRad(null);
    setManualRoverTrail([]);
    setDpadDir(null);
    setIsManualMoving(false);
    speakAresCallout(`Switching orbital telemetry to ${nextZone.name}.`, voiceEnabled);
  };

  const handleJumpToLandmark = (nextId: LandingZoneId, landmarkCoord?: NormalizedCoord) => {
    playRadarPing(soundEnabled);
    const nextZone = LANDING_ZONES[nextId];
    setZoneId(nextId);
    setStartCoord(nextZone.defaultStart);
    setTargetCoord(landmarkCoord ?? nextZone.defaultTarget);
    setActiveTab('tactical');
    setIsSimulating(false);
    setIsPaused(false);
    setProgressRatio(0);
    setHazardAlert(null);
    setEmergencyOrigin(null);
    setUsedO2BeforeDivert(0);
    setUsedBatteryBeforeDivert(0);
    setElapsedMinBeforeDivert(0);
    setDistanceBeforeDivertKm(0);
    setCollectedSamples([]);
    setUmbilicalShared(false);
    setEva2LagHold(false);
    setDriveRoverActive(false);
    setManualRoverPos(null);
    setManualRoverHeadingRad(null);
    setManualRoverTrail([]);
    setDpadDir(null);
    setIsManualMoving(false);
    speakAresCallout(`Targeting Martian landmark in ${nextZone.name}.`, voiceEnabled);
  };

  const comparativeRoutes = useMemo(
    () => generateComparativeRoutes(zone, startCoord, targetCoord, hazardAlert),
    [zone, startCoord, targetCoord, hazardAlert]
  );

  const emergencyRoute = useMemo(() => {
    if (!hazardAlert?.active) return null;
    const origin = emergencyOrigin ?? startCoord;
    return computeEmergencyShelterRoute(zone, origin, hazardAlert);
  }, [zone, hazardAlert, emergencyOrigin, startCoord]);

  const activeRoute =
    hazardAlert?.active && emergencyRoute
      ? emergencyRoute
      : comparativeRoutes[selectedStrategy];

  const uhfShadowGrid = useMemo(
    () => computeUhfShadowGrid(zone, startCoord),
    [zone, startCoord]
  );

  const interpolated = useMemo(
    () => interpolateAlongRoute(activeRoute, progressRatio),
    [activeRoute, progressRatio]
  );

  const directCommCheck = useMemo(
    () => computeUHFCommLinkLOS(zone, startCoord, activeRoute, hazardAlert),
    [zone, startCoord, activeRoute, hazardAlert]
  );

  const bestRelayProgress = useMemo(() => {
    if (directCommCheck.status !== 'SHADOW') return null;
    return findBestRoverRelayProgress(zone, startCoord, activeRoute);
  }, [zone, startCoord, activeRoute, directCommCheck.status]);

  // Parked position clearly visible beside START BASE (>=45px separation from EVA-1)
  const parkedRoverPos = useMemo<NormalizedCoord>(
    () => ({
      x:
        startCoord.x > 0.82
          ? Math.max(0.05, startCoord.x - 0.068)
          : Math.min(0.95, startCoord.x + 0.068),
      y:
        startCoord.y < 0.16
          ? Math.min(0.95, startCoord.y + 0.052)
          : Math.max(0.05, startCoord.y - 0.052),
    }),
    [startCoord.x, startCoord.y]
  );

  const parkedRoverHeadingRad = useMemo(
    () => Math.atan2(targetCoord.y - parkedRoverPos.y, targetCoord.x - parkedRoverPos.x),
    [targetCoord.x, targetCoord.y, parkedRoverPos.x, parkedRoverPos.y]
  );

  // Scout Rover companion (Manual teleop when DRIVE ROVER is active, otherwise autonomous 200m lead + ridge UHF relay)
  const scoutRoverState = useMemo(() => {
    const leadKm = 0.2; // 200 meters ahead
    const leadRatio = Math.min(0.22, leadKm / Math.max(0.25, activeRoute.distanceKm));
    let scoutProgress = Math.min(1, progressRatio + leadRatio);

    const simTraverseActive = isSimulating || (progressRatio > 0 && progressRatio < 1);
    if (
      !driveRoverActive &&
      simTraverseActive &&
      bestRelayProgress !== null &&
      scoutProgress >= bestRelayProgress &&
      progressRatio >= bestRelayProgress - 0.05
    ) {
      scoutProgress = bestRelayProgress;
    }

    const useManualCoord =
      driveRoverActive || (manualRoverPos !== null && !isSimulating && progressRatio === 0);
    const scoutInterp = interpolateAlongRoute(activeRoute, scoutProgress);

    const roverX = useManualCoord
      ? (manualRoverPos ?? parkedRoverPos).x
      : simTraverseActive
      ? scoutInterp.x
      : parkedRoverPos.x;
    const roverY = useManualCoord
      ? (manualRoverPos ?? parkedRoverPos).y
      : simTraverseActive
      ? scoutInterp.y
      : parkedRoverPos.y;
    const roverHeading = useManualCoord
      ? (manualRoverHeadingRad ?? parkedRoverHeadingRad)
      : simTraverseActive
      ? scoutInterp.headingRad
      : parkedRoverHeadingRad;

    const active = driveRoverActive || simTraverseActive;
    const isMoving = driveRoverActive ? isManualMoving : simTraverseActive && !isPaused;
    const scoutCell = sampleCellAt(zone, { x: roverX, y: roverY }, hazardAlert);
    const isClear =
      scoutCell.slopeDeg <= SUIT_STEEP_SLOPE_THRESHOLD_DEG &&
      scoutCell.radiationMsVPerHr <= 0.45 &&
      scoutCell.windSpeedMs <= 16;

    const hazcam = computeRoverHazcamTelemetry(
      zone,
      { x: roverX, y: roverY },
      roverHeading,
      isMoving,
      hazardAlert
    );

    return {
      active,
      isMoving,
      progressRatio: scoutProgress,
      x: roverX,
      y: roverY,
      headingRad: roverHeading,
      slopeDeg: scoutCell.slopeDeg,
      radiationMsVPerHr: scoutCell.radiationMsVPerHr,
      isClear,
      statusLabel: isClear ? 'SCOUT CLEAR' : 'HAZARD DETECTED',
      hazcam,
    };
  }, [
    activeRoute,
    progressRatio,
    zone,
    hazardAlert,
    isSimulating,
    isPaused,
    bestRelayProgress,
    driveRoverActive,
    manualRoverPos,
    manualRoverHeadingRad,
    parkedRoverPos,
    parkedRoverHeadingRad,
    isManualMoving,
  ]);

  const commLinkStatus = useMemo(
    () =>
      computeUHFCommLinkLOS(
        zone,
        startCoord,
        activeRoute,
        hazardAlert,
        {
          active: scoutRoverState.active,
          x: scoutRoverState.x,
          y: scoutRoverState.y,
        },
        { x: interpolated.x, y: interpolated.y }
      ),
    [
      zone,
      startCoord,
      activeRoute,
      hazardAlert,
      scoutRoverState.active,
      scoutRoverState.x,
      scoutRoverState.y,
      interpolated.x,
      interpolated.y,
    ]
  );

  const prevRelayActiveRef = useRef(false);
  useEffect(() => {
    const isNowRelay = Boolean(commLinkStatus.relayActive);
    if (isNowRelay && !prevRelayActiveRef.current) {
      playTelemetryChirp(soundEnabled);
      speakAresCallout(
        'Scout Rover positioned on elevated ridge. Mobile UHF radio relay locked, strong link restored.',
        voiceEnabled
      );
    }
    prevRelayActiveRef.current = isNowRelay;
  }, [commLinkStatus.relayActive, soundEnabled, voiceEnabled]);

  const liveCell = useMemo(
    () => sampleCellAt(zone, { x: interpolated.x, y: interpolated.y }, hazardAlert),
    [zone, interpolated.x, interpolated.y, hazardAlert]
  );

  const liveLatLon = useMemo(
    () => normToMarsLatLon(zone, { x: interpolated.x, y: interpolated.y }),
    [zone, interpolated.x, interpolated.y]
  );

  const currentElapsedMin =
    elapsedMinBeforeDivert + progressRatio * activeRoute.walkTimeMinutes;
  const currentDistanceKm = distanceBeforeDivertKm + interpolated.distanceKm;
  const currentRemainingKm = Math.max(0, activeRoute.distanceKm - interpolated.distanceKm);

  // Martian Diurnal Thermal Physics (Sol Clock advancing with EVA duration)
  const diurnalState = useMemo(
    () => computeDiurnalMarsState(solBaseHours + currentElapsedMin / 60, zone.ambientTempC + 63),
    [solBaseHours, currentElapsedMin, zone.ambientTempC]
  );

  // Science Sample Collection Payload Mass Physics (+2.5 kg per sample)
  const samplePayloadImpact = useMemo(
    () => computeSamplePayloadImpact(collectedSamples.length),
    [collectedSamples.length]
  );

  const currentO2ConsumedPct = Math.min(
    100,
    usedO2BeforeDivert +
      progressRatio * activeRoute.oxygenRequiredPct * samplePayloadImpact.o2RateMultiplier
  );
  const currentBatteryConsumedPct = Math.min(
    100,
    usedBatteryBeforeDivert +
      progressRatio * activeRoute.batteryDrainPct * diurnalState.batteryDrainMultiplier
  );

  const rawEva1O2Pct = Math.max(0, 100 - currentO2ConsumedPct);
  const rawEva2O2Pct = Math.max(
    0,
    100 - (currentO2ConsumedPct * 1.18 + (hazardAlert?.active ? 8 : 0))
  );

  // Buddy Life-Support Umbilical Share equalizes O2 reserves when engaged
  const avgCrewO2Pct = Number(((rawEva1O2Pct + rawEva2O2Pct) / 2).toFixed(1));
  const remainingO2Pct = umbilicalShared ? avgCrewO2Pct : rawEva1O2Pct;
  const eva2RemainingO2Pct = umbilicalShared ? avgCrewO2Pct : rawEva2O2Pct;

  const remainingBatteryPct = Math.max(0, 100 - currentBatteryConsumedPct);
  const eva2RemainingBatteryPct = Math.max(0, 100 - currentBatteryConsumedPct * 1.07);

  const metabolicKcalHr = Math.round(
    245 +
      interpolated.slopeDeg * 8.5 +
      (liveCell.windSpeedMs > 12 ? 45 : 0) +
      (isSimulating && !isPaused ? 35 : 0) +
      samplePayloadImpact.extraKcalHr
  );

  // Dual-Astronaut Buddy System: EVA-2 (Science Specialist) follows behind EVA-1
  const eva2State = useMemo(() => {
    const baseLagRatio = eva2LagHold
      ? Math.min(0.35, 0.14 / Math.max(0.25, activeRoute.distanceKm) + 0.12)
      : Math.min(0.06, 0.025 / Math.max(0.25, activeRoute.distanceKm));
    const eva2Progress = Math.max(0, progressRatio - baseLagRatio);
    const eva2Interp = interpolateAlongRoute(activeRoute, eva2Progress);
    const eva2Cell = sampleCellAt(zone, { x: eva2Interp.x, y: eva2Interp.y }, hazardAlert);

    const dxKm = (interpolated.x - eva2Interp.x) * zone.mapWidthKm;
    const dyKm = (interpolated.y - eva2Interp.y) * zone.mapHeightKm;
    const naturalSepMeters = Math.round(Math.hypot(dxKm, dyKm) * 1000);
    const separationMeters = eva2LagHold
      ? Math.max(118, naturalSepMeters)
      : Math.max(12, naturalSepMeters);

    return {
      x: eva2Interp.x,
      y: eva2Interp.y,
      headingRad: eva2Interp.headingRad,
      separationMeters,
      proximityWarning: separationMeters > 100,
      heartRateBpm: Math.round(
        88 +
          (isSimulating && !isPaused ? 12 : 0) +
          (isSimulating ? Math.min(18, eva2Cell.slopeDeg * 0.6) : 0) +
          (hazardAlert?.active ? 16 : 0) +
          (eva2RemainingO2Pct < 25 ? 10 : 0)
      ),
    };
  }, [
    eva2LagHold,
    activeRoute,
    progressRatio,
    zone,
    hazardAlert,
    interpolated.x,
    interpolated.y,
    isSimulating,
    isPaused,
    eva2RemainingO2Pct,
  ]);

  // Nearest uncollected Science / Ice POI within EVA-1 scan radius
  const nearbySciencePoi = useMemo(() => {
    if (!activeLayers.science) return null;
    let best: ScienceTarget | null = null;
    let bestDist = 0.12;
    for (const target of zone.scienceTargets) {
      if (collectedSamples.some((s) => s.targetId === target.id)) continue;
      const d = Math.hypot(interpolated.x - target.x, interpolated.y - target.y);
      if (d <= bestDist) {
        bestDist = d;
        best = target;
      }
    }
    return best;
  }, [activeLayers.science, zone.scienceTargets, collectedSamples, interpolated.x, interpolated.y]);

  const heartRateBpm = Math.round(
    84 +
      (isSimulating && !isPaused ? 10 : 0) +
      (isSimulating ? Math.min(20, interpolated.slopeDeg * 0.65) : 0) +
      (hazardAlert?.active ? 14 : 0) +
      collectedSamples.length * 3
  );

  const lastFrameRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isSimulating || isPaused) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const dtSec = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      const totalSimSec = Math.max(120, activeRoute.walkTimeMinutes * 60);
      const deltaProgress = (dtSec * simSpeedMultiplier) / totalSimSec;

      setProgressRatio((prev) => {
        const next = prev + deltaProgress;
        if (next >= 1) {
          setIsSimulating(false);
          setIsPaused(false);
          return 1;
        }
        return next;
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isSimulating, isPaused, simSpeedMultiplier, activeRoute.walkTimeMinutes]);

  const toggleLayer = (id: LayerId) => {
    playTelemetryChirp(soundEnabled);
    setActiveLayers((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetSimulation = (silent = false) => {
    if (!silent) {
      playTelemetryChirp(soundEnabled);
    }
    setIsSimulating(false);
    setIsPaused(false);
    setProgressRatio(0);
    setHazardAlert(null);
    setEmergencyOrigin(null);
    setUsedO2BeforeDivert(0);
    setUsedBatteryBeforeDivert(0);
    setElapsedMinBeforeDivert(0);
    setDistanceBeforeDivertKm(0);
    setUmbilicalShared(false);
    setEva2LagHold(false);
    setDriveRoverActive(false);
    setManualRoverPos(null);
    setManualRoverHeadingRad(null);
    setManualRoverTrail([]);
    setDpadDir(null);
    setIsManualMoving(false);
  };

  // Manual DRIVE ROVER toggle + WASD / Arrow Keys / On-Screen D-pad driving physics loop
  const handleToggleDriveRover = useCallback(() => {
    playTelemetryChirp(soundEnabled);
    setDriveRoverActive((prev) => {
      const next = !prev;
      if (next) {
        const startPt = { x: scoutRoverState.x, y: scoutRoverState.y };
        setManualRoverPos((cur) => cur ?? startPt);
        setManualRoverHeadingRad((cur) => cur ?? scoutRoverState.headingRad);
        setManualRoverTrail((cur) => (cur.length > 0 ? cur : [startPt]));
        speakAresCallout(
          'Scout Rover manual teleoperation active. Use W A S D or arrow keys to scout terrain and establish UHF relay.',
          voiceEnabled
        );
      } else {
        setDpadDir(null);
        setIsManualMoving(false);
        pressedKeysRef.current.clear();
      }
      return next;
    });
  }, [soundEnabled, voiceEnabled, scoutRoverState.x, scoutRoverState.y, scoutRoverState.headingRad]);

  useEffect(() => {
    if (!driveRoverActive) {
      pressedKeysRef.current.clear();
      setIsManualMoving(false);
      return;
    }

    const trackedKeys = new Set([
      'w',
      'a',
      's',
      'd',
      'arrowup',
      'arrowdown',
      'arrowleft',
      'arrowright',
    ]);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (missionBriefOpen || dataDrawerOpen || marsIntelDrawerOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const key = e.key.toLowerCase();
      if (trackedKeys.has(key)) {
        e.preventDefault();
        pressedKeysRef.current.add(key);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      pressedKeysRef.current.delete(key);
    };

    const handleBlur = () => {
      pressedKeysRef.current.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [driveRoverActive, missionBriefOpen, dataDrawerOpen, marsIntelDrawerOpen]);

  useEffect(() => {
    if (!driveRoverActive) return;

    let rafId = 0;
    let lastTs: number | null = null;

    const stepDrive = (now: number) => {
      if (lastTs === null) lastTs = now;
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;

      let vx = dpadDir?.x ?? 0;
      let vy = dpadDir?.y ?? 0;
      const keys = pressedKeysRef.current;
      if (keys.has('w') || keys.has('arrowup')) vy -= 1;
      if (keys.has('s') || keys.has('arrowdown')) vy += 1;
      if (keys.has('a') || keys.has('arrowleft')) vx -= 1;
      if (keys.has('d') || keys.has('arrowright')) vx += 1;

      const mag = Math.hypot(vx, vy);
      if (mag > 0.01) {
        setIsManualMoving(true);
        const nx = vx / mag;
        const ny = vy / mag;
        const heading = Math.atan2(ny, nx);
        setManualRoverHeadingRad(heading);

        setManualRoverPos((prevPos) => {
          const base = prevPos ?? parkedRoverPos;
          const cell = sampleCellAt(zone, base, hazardAlert);
          const slopePenalty = cell.slopeDeg > SUIT_STEEP_SLOPE_THRESHOLD_DEG ? 0.52 : 1.0;
          const speedPerSec = 0.14 * slopePenalty;
          const nextPos = {
            x: Math.max(0.025, Math.min(0.975, base.x + nx * speedPerSec * dt)),
            y: Math.max(0.025, Math.min(0.975, base.y + ny * speedPerSec * dt)),
          };

          setManualRoverTrail((prevTrail) => {
            const last = prevTrail[prevTrail.length - 1];
            if (!last || Math.hypot(nextPos.x - last.x, nextPos.y - last.y) >= 0.009) {
              const updated = [...prevTrail, nextPos];
              return updated.length > 56 ? updated.slice(updated.length - 56) : updated;
            }
            return prevTrail;
          });

          return nextPos;
        });
      } else {
        setIsManualMoving(false);
      }

      rafId = requestAnimationFrame(stepDrive);
    };

    rafId = requestAnimationFrame(stepDrive);
    return () => cancelAnimationFrame(rafId);
  }, [driveRoverActive, dpadDir, parkedRoverPos, zone, hazardAlert]);

  const handleMapClick = (coord: NormalizedCoord) => {
    if (clickMode === 'set_start') {
      playRadarPing(soundEnabled);
      setStartCoord(coord);
      resetSimulation(true);
    } else if (clickMode === 'set_target') {
      playRadarPing(soundEnabled);
      setTargetCoord(coord);
      resetSimulation(true);
    }
  };

  const handleSelectTargetFromPoi = (coord: NormalizedCoord) => {
    playRadarPing(soundEnabled);
    setTargetCoord(coord);
    resetSimulation(true);
  };

  const handleCollectSample = useCallback(
    (target: ScienceTarget) => {
      if (collectedSamples.some((s) => s.targetId === target.id)) return;
      playRadarPing(soundEnabled);
      const sample = buildCollectedSample(target, diurnalState.lmstFormatted);
      setCollectedSamples((prev) => [...prev, sample]);
      speakAresCallout(
        `Core sample logged at ${target.name}. Biosignature scan complete. Suit payload increased by 2.5 kilograms.`,
        voiceEnabled
      );
    },
    [collectedSamples, soundEnabled, diurnalState.lmstFormatted, voiceEnabled]
  );

  const handleSelectSolHour = (nextHour: number) => {
    playTelemetryChirp(soundEnabled);
    setSolBaseHours(nextHour);
    const nextState = computeDiurnalMarsState(nextHour, zone.ambientTempC + 63);
    if (nextState.heaterActive) {
      speakAresCallout(
        `Thermal advisory: Surface temperature dropped to ${nextState.ambientTempC} degrees Celsius. Active xEMU suit heating engaged.`,
        voiceEnabled
      );
    } else {
      speakAresCallout(
        `Martian solar clock updated to ${nextState.phaseLabel.toLowerCase()}, ${nextState.ambientTempC} degrees Celsius.`,
        voiceEnabled
      );
    }
  };

  const handleCycleSolTime = () => {
    const presets = [13.5, 16.5, 18.8, 21.0];
    const currentIdx = presets.findIndex((h) => Math.abs(h - solBaseHours) < 0.6);
    const nextHour = presets[(currentIdx + 1) % presets.length];
    handleSelectSolHour(nextHour);
  };

  const handleToggleBuddyLag = () => {
    playTelemetryChirp(soundEnabled);
    const next = !eva2LagHold;
    setEva2LagHold(next);
    if (next) {
      speakAresCallout(
        'Caution: Buddy separation exceeds 100 meters. Hold position to regroup EVA-1 and EVA-2.',
        voiceEnabled,
        'urgent'
      );
    } else {
      speakAresCallout('EVA-2 regrouped within nominal 100 meter tether range.', voiceEnabled);
    }
  };

  const handleToggleUmbilical = () => {
    if (eva2State.proximityWarning && !umbilicalShared) {
      playKlaxonAlarm(soundEnabled);
      speakAresCallout(
        'Cannot connect umbilical: Crew separation exceeds 100 meters. Regroup crew first.',
        voiceEnabled,
        'urgent'
      );
      return;
    }
    playTelemetryChirp(soundEnabled);
    const next = !umbilicalShared;
    setUmbilicalShared(next);
    if (next) {
      speakAresCallout(
        'Emergency buddy life-support umbilical engaged. Equalizing oxygen reserves between EVA-1 and EVA-2.',
        voiceEnabled
      );
    }
  };

  const handleStartOrToggleSimulation = () => {
    playTelemetryChirp(soundEnabled);
    if (!isSimulating) {
      if (progressRatio >= 1) {
        setProgressRatio(0);
        setUsedO2BeforeDivert(0);
        setUsedBatteryBeforeDivert(0);
        setElapsedMinBeforeDivert(0);
        setDistanceBeforeDivertKm(0);
      }
      setIsSimulating(true);
      setIsPaused(false);
      speakAresCallout(
        `Initiating ${activeRoute.label} EVA traverse in ${zone.name}. Scout rover deployed 200 meters ahead.`,
        voiceEnabled
      );
    } else {
      setIsPaused((p) => !p);
    }
  };

  const triggerSolarStormFresh = useCallback(() => {
    playKlaxonAlarm(soundEnabled);
    const plannedPts = comparativeRoutes[selectedStrategy].points;
    const aheadRatio = Math.min(0.85, Math.max(0.45, progressRatio + 0.25));
    const aheadIdx = Math.min(
      plannedPts.length - 1,
      Math.floor(aheadRatio * (plannedPts.length - 1))
    );
    const stormPt = plannedPts[aheadIdx] ?? targetCoord;

    const currentPos = { x: interpolated.x, y: interpolated.y };
    setUsedO2BeforeDivert(currentO2ConsumedPct);
    setUsedBatteryBeforeDivert(currentBatteryConsumedPct);
    setElapsedMinBeforeDivert(currentElapsedMin);
    setDistanceBeforeDivertKm(currentDistanceKm);
    setEmergencyOrigin(currentPos);
    setProgressRatio(0);

    setActiveLayers((prev) => ({
      ...prev,
      radiation: true,
      weather: true,
    }));

    setHazardAlert({
      active: true,
      flareClass: 'X2.4',
      stormCenter: { x: stormPt.x, y: stormPt.y },
      stormRadius: 0.19,
      peakDoseMsVPerHr: 3.85,
      windSurgeMs: 14.5,
      issuedAtSolTime: diurnalState.lmstFormatted,
    });

    speakAresCallout(
      'Warning: X2.4 Solar Energetic Particle event detected. Diverting EVA-1 and EVA-2 to lava-tube shelter.',
      voiceEnabled,
      'urgent'
    );
  }, [
    soundEnabled,
    voiceEnabled,
    comparativeRoutes,
    selectedStrategy,
    progressRatio,
    targetCoord,
    interpolated.x,
    interpolated.y,
    currentO2ConsumedPct,
    currentBatteryConsumedPct,
    currentElapsedMin,
    currentDistanceKm,
    diurnalState.lmstFormatted,
  ]);

  const handleTriggerSolarStorm = () => {
    if (hazardAlert?.active) {
      resetSimulation(false);
      return;
    }
    triggerSolarStormFresh();
  };

  const stopJudgeDemo = useCallback(
    (playCue = true) => {
      if (playCue) {
        playTelemetryChirp(soundEnabled);
      }
      setDemoActive(false);
      setDemoElapsedMs(0);
      triggeredDemoStepRef.current = 0;
    },
    [soundEnabled]
  );

  const startJudgeDemo = () => {
    if (demoActive) {
      stopJudgeDemo(true);
      return;
    }
    playTelemetryChirp(soundEnabled);
    setHazardAlert(null);
    setEmergencyOrigin(null);
    setIsSimulating(false);
    setIsPaused(false);
    setProgressRatio(0);
    setUsedO2BeforeDivert(0);
    setUsedBatteryBeforeDivert(0);
    setElapsedMinBeforeDivert(0);
    setDistanceBeforeDivertKm(0);
    setVisorHudActive(false);
    setActiveLayers((prev) => ({
      ...prev,
      topography: false,
      radiation: false,
    }));

    demoStartTimeRef.current = Date.now();
    triggeredDemoStepRef.current = 0;
    setDemoElapsedMs(0);
    setDemoActive(true);
  };

  const demoStep: 1 | 2 | 3 | null = !demoActive
    ? null
    : demoElapsedMs < 4000
    ? 1
    : demoElapsedMs < 8000
    ? 2
    : 3;

  useEffect(() => {
    if (!demoActive) return;

    const timerId = window.setInterval(() => {
      const elapsed = Date.now() - demoStartTimeRef.current;
      if (elapsed >= 12000) {
        setDemoActive(false);
        setDemoElapsedMs(0);
        triggeredDemoStepRef.current = 0;
        return;
      }
      setDemoElapsedMs(elapsed);
    }, 100);

    return () => window.clearInterval(timerId);
  }, [demoActive]);

  const latestStormTriggerRef = useRef(triggerSolarStormFresh);
  latestStormTriggerRef.current = triggerSolarStormFresh;

  useEffect(() => {
    if (!demoActive || demoStep === null) return;

    if (demoStep === 1 && demoElapsedMs >= 300 && triggeredDemoStepRef.current < 1) {
      triggeredDemoStepRef.current = 1;
      playTelemetryChirp(soundEnabled);
      setActiveTab('tactical');
      setActiveLayers((prev) => ({
        ...prev,
        topography: true,
        radiation: true,
      }));
    } else if (demoStep === 2 && triggeredDemoStepRef.current < 2) {
      triggeredDemoStepRef.current = 2;
      playTelemetryChirp(soundEnabled);
      setSelectedStrategy('safest');
      setProgressRatio(0.06);
      setIsSimulating(true);
      setIsPaused(false);
    } else if (demoStep === 3 && triggeredDemoStepRef.current < 3) {
      triggeredDemoStepRef.current = 3;
      setVisorHudActive(true);
      latestStormTriggerRef.current();
    }
  }, [demoActive, demoStep, demoElapsedMs, soundEnabled]);

  const stopPitchShowcase = useCallback((closeModal = true) => {
    const session = pitchSessionRef.current;
    pitchSessionRef.current = null;
    if (session) {
      session.stop();
    }
    setPitchActive(false);
    setPitchRecording(false);
    setPitchElapsedMs(0);
    setIsManualMoving(false);
    setDpadDir(null);
    pitchStepRef.current = 0;
    if (closeModal) {
      setMissionBriefOpen(false);
    }
  }, []);

  const launchPitchSequence = useCallback(
    (recordingActive: boolean) => {
      setDemoActive(false);
      setDemoElapsedMs(0);
      triggeredDemoStepRef.current = 0;

      const jezero = LANDING_ZONES.jezero;
      const startPt = { x: 0.67, y: 0.58 };
      setZoneId('jezero');
      setActiveTab('tactical');
      setMissionBriefOpen(false);
      setDataDrawerOpen(false);
      setStartCoord(jezero.defaultStart);
      setTargetCoord(jezero.defaultTarget);
      setSelectedStrategy('safest');
      setActiveLayers({
        topography: true,
        weather: false,
        radiation: true,
        science: true,
      });
      setIsSimulating(false);
      setIsPaused(false);
      setSimSpeedMultiplier(60);
      setProgressRatio(0);
      setHazardAlert(null);
      setEmergencyOrigin(null);
      setUsedO2BeforeDivert(0);
      setUsedBatteryBeforeDivert(0);
      setElapsedMinBeforeDivert(0);
      setDistanceBeforeDivertKm(0);
      setCollectedSamples([]);
      setUmbilicalShared(false);
      setEva2LagHold(false);
      setVisorHudActive(false);
      setSolBaseHours(13.5);
      setDriveRoverActive(true);
      setManualRoverPos(startPt);
      setManualRoverHeadingRad(Math.atan2(-0.14, -0.19));
      setManualRoverTrail([startPt]);
      setDpadDir(null);
      setIsManualMoving(true);

      pitchStartTimeRef.current = Date.now();
      pitchStepRef.current = 1;
      setPitchElapsedMs(0);
      setPitchRecording(recordingActive);
      setPitchActive(true);
      setPitchNotice(null);

      playTelemetryChirp(soundEnabled);
      speakAresCallout(
        'AresNav pitch telemetry online. Scout Rover manual teleoperation engaged in Jezero Crater.',
        voiceEnabled
      );
    },
    [soundEnabled, voiceEnabled]
  );

  const handleStartPitchRecording = useCallback(async () => {
    if (pitchActive) {
      stopPitchShowcase(true);
      return;
    }

    setPitchNotice(null);
    const session = await startTabPitchCapture({
      onSaved: (filename) => {
        playTelemetryChirp(true);
        setPitchNotice({
          kind: 'saved',
          text: `Saved ${filename}`,
        });
        window.setTimeout(() => {
          setPitchNotice((prev) => (prev?.kind === 'saved' ? null : prev));
        }, 5500);
      },
      onUserEndedShare: () => {
        stopPitchShowcase(true);
      },
      onError: (message) => {
        setPitchNotice({
          kind: 'error',
          text: message,
          canFallbackPreview: true,
        });
      },
    });

    if (!session) return;
    pitchSessionRef.current = session;
    launchPitchSequence(true);
  }, [pitchActive, stopPitchShowcase, launchPitchSequence]);

  useEffect(() => {
    return () => {
      if (pitchSessionRef.current) {
        pitchSessionRef.current.stop();
        pitchSessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!pitchActive) return;

    const timerId = window.setInterval(() => {
      const elapsed = Date.now() - pitchStartTimeRef.current;
      if (elapsed >= PITCH_DURATION_MS) {
        stopPitchShowcase(true);
        return;
      }
      setPitchElapsedMs(elapsed);

      const jezero = LANDING_ZONES.jezero;

      // Phase 1 (0s-6s): Drive 6-wheel Scout Rover smoothly across Jezero Crater
      if (elapsed < 6000) {
        const rawT = Math.max(0, Math.min(1, (elapsed - 350) / 5100));
        const s = rawT * rawT * (3 - 2 * rawT);
        const startPt = { x: 0.67, y: 0.58 };
        const endPt = { x: 0.48, y: 0.44 };
        const arcLift = Math.sin(rawT * Math.PI) * 0.045;
        const nx = startPt.x + (endPt.x - startPt.x) * s;
        const ny = startPt.y + (endPt.y - startPt.y) * s - arcLift;

        const dtEps = 0.02;
        const arcNext = Math.sin(Math.min(1, rawT + dtEps) * Math.PI) * 0.045;
        const dx = (endPt.x - startPt.x) * dtEps;
        const dy = (endPt.y - startPt.y) * dtEps - (arcNext - arcLift);

        setManualRoverPos({ x: nx, y: ny });
        if (Math.hypot(dx, dy) > 0.0001) {
          setManualRoverHeadingRad(Math.atan2(dy, dx));
        }
        setIsManualMoving(rawT > 0 && rawT < 0.99);
        setManualRoverTrail((prev) => {
          const last = prev[prev.length - 1];
          if (!last || Math.hypot(nx - last.x, ny - last.y) >= 0.0085) {
            const next = [...prev, { x: nx, y: ny }];
            return next.length > 64 ? next.slice(next.length - 64) : next;
          }
          return prev;
        });
      }

      // Phase 2 Start (6s): Waypoint across crater rim -> UHF SIGNAL SHADOW
      if (elapsed >= 6000 && pitchStepRef.current < 2) {
        pitchStepRef.current = 2;
        playKlaxonAlarm(soundEnabled);
        const rimTarget = { x: 0.1, y: 0.3 };
        setTargetCoord(rimTarget);
        setSelectedStrategy('fastest');
        setDriveRoverActive(true);

        const shadowRoutes = generateComparativeRoutes(
          jezero,
          jezero.defaultStart,
          rimTarget,
          null
        );
        const chosen = shadowRoutes.fastest;
        const bestProg = findBestRoverRelayProgress(
          jezero,
          jezero.defaultStart,
          chosen
        );
        if (bestProg !== null) {
          const interpRelay = interpolateAlongRoute(chosen, bestProg);
          pitchRelayCoordRef.current = { x: interpRelay.x, y: interpRelay.y };
        } else {
          pitchRelayCoordRef.current = { x: 0.46, y: 0.27 };
        }

        const valleyPt = { x: 0.69, y: 0.59 };
        setManualRoverPos(valleyPt);
        setManualRoverHeadingRad(
          Math.atan2(
            pitchRelayCoordRef.current.y - valleyPt.y,
            pitchRelayCoordRef.current.x - valleyPt.x
          )
        );
        setManualRoverTrail([valleyPt]);
        setIsManualMoving(false);
        speakAresCallout(
          'Caution: UHF signal shadow behind crater rim. Deploying Scout Rover onto elevated ridge.',
          voiceEnabled
        );
      }

      // Phase 2 Climb (8.4s-11.8s): Move Scout Rover onto high ground -> STRONG relay
      if (elapsed >= 8400 && elapsed < 13000) {
        const rawT = Math.max(0, Math.min(1, (elapsed - 8400) / 3300));
        const s = rawT * rawT * (3 - 2 * rawT);
        const origin = { x: 0.69, y: 0.59 };
        const goal = pitchRelayCoordRef.current;
        const nx = origin.x + (goal.x - origin.x) * s;
        const ny = origin.y + (goal.y - origin.y) * s;
        setManualRoverPos({ x: nx, y: ny });
        setManualRoverHeadingRad(Math.atan2(goal.y - origin.y, goal.x - origin.x));
        setIsManualMoving(rawT < 0.99);
        setManualRoverTrail((prev) => {
          const last = prev[prev.length - 1];
          if (!last || Math.hypot(nx - last.x, ny - last.y) >= 0.0085) {
            const next = [...prev, { x: nx, y: ny }];
            return next.length > 64 ? next.slice(next.length - 64) : next;
          }
          return prev;
        });
      }

      // Phase 3 (13s-21s): Activate VISOR HUD + Sol -85°C Thermal + 60x Mission Simulation
      if (elapsed >= 13000 && pitchStepRef.current < 3) {
        pitchStepRef.current = 3;
        playTelemetryChirp(soundEnabled);
        setDriveRoverActive(false);
        setManualRoverPos(null);
        setManualRoverHeadingRad(null);
        setManualRoverTrail([]);
        setIsManualMoving(false);
        setTargetCoord(jezero.defaultTarget);
        setSelectedStrategy('science');
        setVisorHudActive(true);
        setSolBaseHours(21.0);
        setSimSpeedMultiplier(60);
        setProgressRatio(0.08);
        setIsSimulating(true);
        setIsPaused(false);
        speakAresCallout(
          'xEMU Visor HUD engaged at minus eighty five degrees Celsius. Sixty X crew traverse active.',
          voiceEnabled
        );
      }

      // Phase 3 Sample Collection (17.2s): Collect Wildcat Ridge Mudstone core sample
      if (elapsed >= 17200 && pitchStepRef.current < 4) {
        pitchStepRef.current = 4;
        const targetSci = jezero.scienceTargets[0];
        if (targetSci) {
          playRadarPing(soundEnabled);
          const thermal = computeDiurnalMarsState(21.0, jezero.ambientTempC + 63);
          const sample = buildCollectedSample(targetSci, thermal.lmstFormatted);
          setCollectedSamples((prev) =>
            prev.some((item) => item.targetId === targetSci.id)
              ? prev
              : [...prev, sample]
          );
          speakAresCallout(
            `PIXL core sample collected at ${targetSci.name}. Payload plus 2.5 kilograms.`,
            voiceEnabled
          );
        }
      }

      // Phase 4 (21s-29s): Trigger X2.4 SOLAR STORM -> Autonomous Shelter Re-Route
      if (elapsed >= 21000 && pitchStepRef.current < 5) {
        pitchStepRef.current = 5;
        latestStormTriggerRef.current();
        setSimSpeedMultiplier(60);
        setIsSimulating(true);
        setIsPaused(false);
      }

      // Phase 5 (29s-35s): Switch to 02 // TELEMETRY & FLIGHT ANALYTICS
      if (elapsed >= 29000 && pitchStepRef.current < 6) {
        pitchStepRef.current = 6;
        playTelemetryChirp(soundEnabled);
        setVisorHudActive(false);
        setIsPaused(true);
        setActiveTab('analytics');
        speakAresCallout(
          'Displaying full elevation profile, crew buddy telemetry, and NASA flight plan.',
          voiceEnabled
        );
      }

      // Phase 5 Finale (32s-35s): Open Print NASA Flight Plan preview
      if (elapsed >= 32000 && pitchStepRef.current < 7) {
        pitchStepRef.current = 7;
        playTelemetryChirp(soundEnabled);
        setMissionBriefOpen(true);
      }
    }, 50);

    return () => window.clearInterval(timerId);
  }, [pitchActive, soundEnabled, voiceEnabled, stopPitchShowcase]);

  const handleExportEvaPlan = () => {
    const startLatLon = normToMarsLatLon(zone, startCoord);
    const targetLatLon = normToMarsLatLon(zone, targetCoord);

    const payload = {
      schemaVersion: '1.0',
      missionControl: 'AresNav: Marswalk Mission Planner',
      exportedAtUtc: new Date().toISOString(),
      sector: {
        id: zone.id,
        name: zone.name,
        regionSubtitle: zone.regionSubtitle,
        missionReference: zone.missionReference,
        centerLat: zone.centerLat,
        centerLon: zone.centerLon,
        datumElevationM: zone.datumElevationM,
        ambientTempC: zone.ambientTempC,
        pressurePa: zone.pressurePa,
        gravityMs2: MARS_GRAVITY_MS2,
      },
      coordinates: {
        startBase: {
          normalized: startCoord,
          lat: Number(startLatLon.lat.toFixed(5)),
          lon: Number(startLatLon.lon.toFixed(5)),
          formatted: `${startLatLon.latFormatted}, ${startLatLon.lonFormatted}`,
        },
        targetWaypoint: {
          normalized: targetCoord,
          lat: Number(targetLatLon.lat.toFixed(5)),
          lon: Number(targetLatLon.lon.toFixed(5)),
          formatted: `${targetLatLon.latFormatted}, ${targetLatLon.lonFormatted}`,
        },
        eva1CurrentPosition: {
          normalized: { x: Number(interpolated.x.toFixed(4)), y: Number(interpolated.y.toFixed(4)) },
          lat: Number(liveLatLon.lat.toFixed(5)),
          lon: Number(liveLatLon.lon.toFixed(5)),
          elevationM: interpolated.elevationM,
          slopeDeg: interpolated.slopeDeg,
        },
        routeWaypoints: activeRoute.points.map((pt, idx) => {
          const coords = normToMarsLatLon(zone, pt);
          return {
            seq: idx + 1,
            distanceKm: pt.distanceKm,
            lat: Number(coords.lat.toFixed(5)),
            lon: Number(coords.lon.toFixed(5)),
            elevationM: pt.elevationM,
            slopeDeg: pt.slopeDeg,
            radiationMsVPerHr: pt.radiationMsVPerHr,
            windSpeedMs: pt.windSpeedMs,
          };
        }),
      },
      chosenRoute: {
        strategy: activeRoute.strategy,
        label: activeRoute.label,
        subtitle: activeRoute.subtitle,
        distanceKm: activeRoute.distanceKm,
        walkTimeMinutes: activeRoute.walkTimeMinutes,
        oxygenRequiredPct: activeRoute.oxygenRequiredPct,
        batteryDrainPct: activeRoute.batteryDrainPct,
        peakSlopeDeg: activeRoute.peakSlopeDeg,
        avgSlopeDeg: activeRoute.avgSlopeDeg,
        cumulativeDoseMsV: activeRoute.cumulativeDoseMsV,
        steepSegmentsCount: activeRoute.steepSegmentsCount,
        emergencyDetourActive: Boolean(hazardAlert?.active),
        targetShelter: activeRoute.targetShelter?.name ?? null,
        scienceTargetsVisited: activeRoute.scienceTargetsVisited.map((t) => ({
          id: t.id,
          name: t.name,
          kind: t.kind,
          instrument: t.instrument,
        })),
      },
      uhfCommLinkLOS: commLinkStatus,
      communicationsLatency: {
        earthOneWayDelay: '14m 18s',
        earthRoundTripDelay: '28m 36s',
        autonomousAiMode: 'ACTIVE',
      },
      spaceWeatherDONKI: {
        feedStatus: donkiStatus,
        activeSolarStormAlert: hazardAlert?.active
          ? {
              flareClass: hazardAlert.flareClass,
              issuedAtSolTime: hazardAlert.issuedAtSolTime,
              peakDoseMsVPerHr: hazardAlert.peakDoseMsVPerHr,
              windSurgeMs: hazardAlert.windSurgeMs,
              stormCenter: hazardAlert.stormCenter,
            }
          : null,
        recentFlareEvents: donkiEvents,
      },
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aresnav-eva-plan-${zone.id}-${activeRoute.strategy}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportConfirmed(true);
    playTelemetryChirp(soundEnabled);
    setTimeout(() => setExportConfirmed(false), 2400);
  };

  return (
    <div className="relative min-h-screen flex flex-col text-slate-100 overflow-x-hidden print:h-auto print:overflow-visible">
      {/* Full-Viewport Cosmic Mars & Earth Backdrop */}
      <div className="no-print fixed inset-0 z-0 pointer-events-none select-none bg-[#04060B]">
        {!bgFailed ? (
          <>
            {/* Mobile & Tablet: Top-right scaled backdrop so Earth stays compact like laptop view */}
            <img
              src="/assets/aistudio/Untitled_Design__5__e74bfd91.png"
              alt="Mars and Earth orbital view with sun corona and starfield"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              className="lg:hidden absolute top-0 right-0 w-full h-[210px] sm:h-[250px] md:h-[295px] object-cover object-right-top brightness-[0.95] contrast-[1.04] [mask-image:linear-gradient(to_bottom,black_52%,transparent_100%)]"
            />
            {/* Desktop (lg+): Full widescreen composition */}
            <img
              src="/assets/aistudio/Untitled_Design__5__e74bfd91.png"
              alt="Mars and Earth orbital view with sun corona and starfield"
              referrerPolicy="no-referrer"
              onError={() => setBgFailed(true)}
              className="hidden lg:block w-full h-full object-fill object-center brightness-[0.95] contrast-[1.03]"
            />
          </>
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#140907] via-[#070B14] to-[#04060B]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-[#04060B]/20 to-[#04060B]/48" />
      </div>

      {/* Slim Mobile Viewport Notice (< 768px) */}
      {!mobileNoticeDismissed && (
        <div
          role="status"
          className="no-print md:hidden relative z-30 flex items-center justify-between gap-2 px-2.5 py-1 bg-gradient-to-r from-[#071021]/96 via-[#0D1A33]/96 to-[#071021]/96 border-b border-sky-400/35 text-[10px] font-mono text-sky-100 shadow-[0_3px_10px_rgba(0,0,0,0.55)]"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Monitor className="w-3 h-3 text-orange-400 shrink-0" />
            <span className="leading-tight truncate">
              Best on Desktop/Laptop or Landscape mode for full Teleop view.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNoticeDismissed(true)}
            aria-label="Dismiss mobile viewport notice"
            className="p-0.5 rounded border border-sky-400/30 bg-slate-900/80 hover:bg-slate-800 text-sky-200 hover:text-white shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Compact Mobile & Tablet App Header (< lg): Left Action Buttons | Right ARESNav Logo on Compact Earth */}
      <header className="no-print lg:hidden relative z-20 w-full px-2 sm:px-3.5 pt-1 pb-0.5 flex flex-col gap-1 shrink-0">
        {/* Row 1: Left Action Buttons (Controls, Rec, Demo) | Right Highlighted ARESNav Logo over Earth */}
        <div className="flex items-center justify-between gap-1.5 w-full">
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setSidebarOpen((v) => !v);
              }}
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? 'Close Mission Controls Panel' : 'Open Mission Controls Panel'}
              className="h-7 flex items-center gap-1 px-1.5 sm:px-2.5 rounded-md border border-white/55 border-t-white/80 bg-gradient-to-b from-white/25 via-sky-600/50 to-sky-950/90 text-white font-display text-[10px] sm:text-[11px] font-bold tracking-wide shadow-[0_2px_0_rgba(14,165,233,0.7)] cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3 h-3 text-white shrink-0" />
              <span>Controls</span>
            </button>

            <button
              type="button"
              onClick={
                pitchActive
                  ? () => stopPitchShowcase(true)
                  : handleStartPitchRecording
              }
              className={`h-7 flex items-center justify-center gap-1 px-1.5 sm:px-2.5 rounded-md border font-display text-[10px] sm:text-[11px] font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                pitchActive
                  ? 'bg-rose-600 border-rose-300 text-white'
                  : 'bg-[#1A0D10]/90 border-orange-400/55 text-amber-200 hover:text-white'
              }`}
            >
              {pitchActive ? (
                <>
                  <Square className="w-2.5 h-2.5 fill-current shrink-0" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <span className="sm:hidden">🎬 Rec</span>
                  <span className="hidden sm:inline">🎬 Record Video</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={startJudgeDemo}
              aria-pressed={demoActive}
              className={`h-7 flex items-center justify-center gap-1 px-1.5 sm:px-2.5 rounded-md border font-display text-[10px] sm:text-[11px] font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                demoActive
                  ? 'bg-rose-950/85 border-rose-400/75 text-rose-200'
                  : 'bg-[#071021]/85 border-sky-400/50 text-sky-200 hover:text-white'
              }`}
            >
              {demoActive ? (
                <>
                  <Square className="w-2.5 h-2.5 fill-current text-rose-300 shrink-0" />
                  <span>Stop</span>
                </>
              ) : (
                <span>▶ Demo</span>
              )}
            </button>
          </div>

          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="relative inline-flex flex-col items-stretch w-max shrink-0 md:mr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-3 -inset-y-1 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(2,6,16,0.45)_20%,transparent_80%)] blur-md"
            />
            <TransparentLogo
              src="/assets/aistudio/AresNav_Marswalk_Mission_Planner_Logo_d7ab8fda.png"
              alt="AresNav Marswalk Mission Planner"
              hideBuiltInTagline
              className="relative z-10 h-8 sm:h-10 w-auto object-contain select-none shrink-0 brightness-[1.2] contrast-[1.24] saturate-[1.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] drop-shadow-[0_0_8px_rgba(56,189,248,0.4)]"
            />
            <div className="-mt-1 pl-[18%] pr-0.5 flex items-center gap-1 w-full relative z-20">
              <span className="h-[1.5px] flex-1 bg-gradient-to-r from-cyan-400/90 to-[#8CFF3B] rounded-full" />
              <span className="font-display font-bold italic text-[7px] sm:text-[8.5px] tracking-[0.02em] text-[#8CFF3B] whitespace-nowrap leading-none drop-shadow-[0_1px_3px_rgba(0,0,0,1)]">
                Marswalk Mission Planner
              </span>
              <span className="h-[1.5px] w-2 bg-[#8CFF3B] rounded-full" />
            </div>
          </a>
        </div>

        {/* Row 2 & 3 (Merged into 1 compact bar on md:, 2 compact full-width rows on mobile) */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-1 w-full">
          {/* Segmented 3D White Tabs */}
          <div
            role="tablist"
            aria-label="Mission Control Console Views"
            className="h-8 grid grid-cols-2 md:flex items-center gap-1 p-0.5 rounded-lg bg-[#050A14]/90 border border-white/15 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)] w-full md:w-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tactical'}
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setActiveTab('tactical');
              }}
              className={`h-full flex items-center justify-center gap-1.5 px-2.5 rounded-md text-[10.5px] sm:text-[11px] font-display font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'tactical'
                  ? '-translate-y-[0.5px] bg-gradient-to-b from-white/35 via-sky-500/50 to-sky-900/80 border border-white/85 border-t-white text-white shadow-[0_2px_0_rgba(14,165,233,0.78),0_4px_10px_rgba(56,189,248,0.35),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                  : 'bg-gradient-to-b from-white/14 via-slate-800/85 to-slate-950/95 border border-white/25 border-t-white/40 text-white/85 hover:text-white shadow-[0_1.5px_0_rgba(2,6,23,0.92),inset_0_1px_0_rgba(255,255,255,0.28)]'
              }`}
            >
              <MapIcon className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white shrink-0" />
              <span>Map &amp; Rover</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setActiveTab('analytics');
              }}
              className={`h-full flex items-center justify-center gap-1.5 px-2.5 rounded-md text-[10.5px] sm:text-[11px] font-display font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'analytics'
                  ? '-translate-y-[0.5px] bg-gradient-to-b from-white/35 via-orange-500/50 to-amber-900/80 border border-white/85 border-t-white text-white shadow-[0_2px_0_rgba(249,115,22,0.78),0_4px_10px_rgba(249,115,22,0.35),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                  : 'bg-gradient-to-b from-white/14 via-slate-800/85 to-slate-950/95 border border-white/25 border-t-white/40 text-white/85 hover:text-white shadow-[0_1.5px_0_rgba(2,6,23,0.92),inset_0_1px_0_rgba(255,255,255,0.28)]'
              }`}
            >
              <BarChart3 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white shrink-0" />
              <span>Analytics &amp; Crew</span>
            </button>
          </div>

          {/* Landing Zones + NASA Data + Live Mars Intel */}
          <div className="flex items-center justify-between gap-1 w-full md:w-auto">
            <nav
              aria-label="Mars landing zones"
              className="h-7 flex-1 md:flex-initial grid grid-cols-4 md:flex items-center gap-1 md:gap-2 px-1.5 sm:px-2 rounded-md bg-[#050811]/85 border border-sky-400/25"
            >
              {LANDING_ZONE_LIST.map((z) => {
                const active = z.id === zoneId;
                const shortName = z.name.split(' ')[0];
                return (
                  <button
                    key={z.id}
                    type="button"
                    title={z.name}
                    aria-label={z.name}
                    onClick={() => handleSelectZone(z.id)}
                    className={`py-0.5 text-center text-[10px] sm:text-[10.5px] font-display font-semibold tracking-wide border-b-2 transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'border-orange-400 ares-text-solar'
                        : 'border-transparent text-slate-200 hover:text-sky-300'
                    }`}
                  >
                    {shortName}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setDataDrawerOpen(true)}
                title="Open NASA Data Sources & DONKI Space Weather Feed"
                className="h-7 flex items-center gap-1 px-1.5 sm:px-2 rounded-md bg-gradient-to-b from-white/12 via-black/80 to-black/95 border border-white/25 border-t-white/45 text-[10px] font-display font-bold whitespace-nowrap cursor-pointer"
              >
                <Database className="w-3 h-3 text-orange-400 shrink-0" />
                <span className="ares-text-solar">NASA</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playTelemetryChirp(soundEnabled);
                  setMarsIntelDrawerOpen(true);
                }}
                title="Open Live Mars Planetary Intel, Perseverance Photos & USGS Landmarks"
                className="h-7 flex items-center gap-1 px-1.5 sm:px-2 rounded-md bg-gradient-to-b from-sky-500/25 via-[#071324]/90 to-[#040914]/95 border border-cyan-400/45 text-[10px] font-display font-bold text-cyan-100 whitespace-nowrap cursor-pointer"
              >
                <span>📡 Intel</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Clean Straight Desktop Top Bar (lg+): Left Buttons | Highlighted ARESNav Logo on Blue Earth | Far-Right Record & Demo */}
      <header className="no-print hidden lg:flex relative z-20 overflow-visible w-full px-3.5 pt-1 pb-0.5 flex-nowrap items-center justify-between gap-2 shrink-0">
        {/* Left Straight Button Line: Zones + View Tabs + NASA Data + Compact Live Mars Intel */}
        <div className="flex flex-nowrap items-center justify-start gap-1.5 xl:gap-2 shrink-0">
          <nav
            aria-label="Mars landing zones"
            className="h-8 flex items-center gap-2 xl:gap-2.5 px-2.5 rounded-md bg-[#050811]/80 border border-sky-400/25 shrink-0"
          >
            {LANDING_ZONE_LIST.map((z) => {
              const active = z.id === zoneId;
              const shortName = z.name.split(' ')[0];
              return (
                <button
                  key={z.id}
                  type="button"
                  title={z.name}
                  aria-label={z.name}
                  onClick={() => handleSelectZone(z.id)}
                  className={`py-0.5 text-[11px] xl:text-[12px] font-display font-semibold tracking-wide border-b-2 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-orange-400 ares-text-solar'
                      : 'border-transparent text-slate-200 hover:text-sky-300'
                  }`}
                >
                  {shortName}
                </button>
              );
            })}
          </nav>

          <div
            role="tablist"
            aria-label="Mission Control Console Views"
            className="h-9 flex items-center gap-1.5 p-1 rounded-lg bg-[#050A14]/90 border border-white/15 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)] overflow-x-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tactical'}
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setActiveTab('tactical');
              }}
              className={`h-full flex items-center gap-1.5 px-2.5 xl:px-3 rounded-md text-[11px] xl:text-[11.5px] font-display font-bold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'tactical'
                  ? '-translate-y-[0.5px] bg-gradient-to-b from-white/35 via-sky-500/50 to-sky-900/80 border border-white/85 border-t-white text-white shadow-[0_3px_0_rgba(14,165,233,0.78),0_6px_14px_rgba(56,189,248,0.42),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                  : 'bg-gradient-to-b from-white/14 via-slate-800/85 to-slate-950/95 border border-white/25 border-t-white/40 text-white/85 hover:text-white hover:border-white/50 shadow-[0_2px_0_rgba(2,6,23,0.92),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-[1px]'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5 text-white shrink-0" />
              <span>Map &amp; Rover</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setActiveTab('analytics');
              }}
              className={`h-full flex items-center gap-1.5 px-2.5 xl:px-3 rounded-md text-[11px] xl:text-[11.5px] font-display font-bold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'analytics'
                  ? '-translate-y-[0.5px] bg-gradient-to-b from-white/35 via-orange-500/50 to-amber-900/80 border border-white/85 border-t-white text-white shadow-[0_3px_0_rgba(249,115,22,0.78),0_6px_14px_rgba(249,115,22,0.42),inset_0_1px_1px_rgba(255,255,255,0.85)]'
                  : 'bg-gradient-to-b from-white/14 via-slate-800/85 to-slate-950/95 border border-white/25 border-t-white/40 text-white/85 hover:text-white hover:border-white/50 shadow-[0_2px_0_rgba(2,6,23,0.92),inset_0_1px_0_rgba(255,255,255,0.28)] active:translate-y-[1px]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 text-white shrink-0" />
              <span>Analytics &amp; Crew</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDataDrawerOpen(true)}
            title="Open NASA Data Sources & DONKI Space Weather Feed"
            className="h-8 flex items-center gap-1.5 px-2 xl:px-2.5 rounded-md backdrop-blur-md bg-gradient-to-b from-white/12 via-black/75 to-black/90 hover:from-white/20 hover:to-black border border-white/20 border-t-white/45 text-[11px] font-display font-bold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span className="ares-text-solar">NASA Data</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playTelemetryChirp(soundEnabled);
              setMarsIntelDrawerOpen(true);
            }}
            title="Open Live Mars Planetary Intel, Perseverance Photos & USGS Landmarks"
            className="h-7 flex items-center gap-1 px-2 rounded-md backdrop-blur-md bg-gradient-to-b from-sky-500/20 via-[#071324]/90 to-[#040914]/95 hover:from-sky-500/30 hover:border-cyan-300/75 border border-cyan-400/45 text-[10px] font-display font-bold tracking-normal text-cyan-100 hover:text-white transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_10px_rgba(34,211,238,0.18)]"
          >
            <span>📡 LIVE INTEL</span>
          </button>
        </div>

        {/* Right Group: Highlighted ARESNav Logo on Blue Earth + Compact Record Video & Demo Buttons */}
        <div className="lg:flex-1 flex items-center justify-end gap-1.5 sm:gap-2 shrink-0 overflow-visible">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="relative inline-flex flex-col items-stretch w-max lg:mr-[5%] xl:mr-[14%] 2xl:mr-[19%] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md"
          >
            {/* Subtle Light-Black Feathered Backdrop + Soft Cyan/Solar Rim Highlight */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-5 -inset-y-1.5 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(2,6,16,0.42)_15%,rgba(2,6,16,0.18)_52%,transparent_84%)] blur-lg"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-4 -inset-y-1 rounded-full bg-[radial-gradient(ellipse_at_26%_48%,rgba(56,189,248,0.24),transparent_58%),radial-gradient(ellipse_at_76%_48%,rgba(249,115,22,0.24),transparent_58%)] blur-lg"
            />
            <TransparentLogo
              src="/assets/aistudio/AresNav_Marswalk_Mission_Planner_Logo_d7ab8fda.png"
              alt="AresNav Marswalk Mission Planner"
              hideBuiltInTagline
              className="relative z-10 h-11 sm:h-12 lg:h-[50px] w-auto object-contain select-none shrink-0 brightness-[1.2] contrast-[1.24] saturate-[1.2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] drop-shadow-[0_0_10px_rgba(56,189,248,0.45)] drop-shadow-[0_0_16px_rgba(249,115,22,0.32)]"
            />
            <div className="-mt-1.5 pl-[18%] pr-0.5 flex items-center gap-1 w-full relative z-20">
              <span className="h-[1.5px] flex-1 bg-gradient-to-r from-cyan-400/90 to-[#8CFF3B] rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.9)]" />
              <span className="font-display font-bold italic text-[9px] sm:text-[9.6px] tracking-[0.025em] text-[#8CFF3B] drop-shadow-[0_1px_4px_rgba(0,0,0,1)] whitespace-nowrap leading-none">
                Marswalk Mission Planner
              </span>
              <span className="h-[1.5px] w-2.5 bg-[#8CFF3B] rounded-full shadow-[0_1px_3px_rgba(0,0,0,0.9)]" />
            </div>
          </a>

          {pitchActive ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="h-8 flex items-center gap-1.5 px-2 rounded-md bg-rose-950/90 border border-rose-500/75 font-mono tabular-nums text-[10.5px] font-bold text-rose-100 shadow-[0_0_14px_rgba(244,63,94,0.4)] whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
                <span>
                  {pitchRecording ? 'REC' : 'PITCH'} {formatMmSs(pitchElapsedMs)} / 00:35
                </span>
              </span>
              <button
                type="button"
                onClick={() => stopPitchShowcase(true)}
                className="h-8 flex items-center gap-1 px-2 rounded-md bg-rose-600 hover:bg-rose-500 border border-rose-300/60 text-white font-display text-[11px] font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer shadow-[0_0_12px_rgba(244,63,94,0.35)]"
              >
                <Square className="w-2.5 h-2.5 fill-current shrink-0" />
                <span>{pitchRecording ? 'Stop & Save' : 'Stop'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartPitchRecording}
              title="Capture browser tab & record 35-second automated NASA pitch video"
              className="flex h-8 items-center gap-1 px-2 rounded-md border border-orange-400/55 bg-gradient-to-b from-[#1A0D10]/90 to-[#0B0608]/95 hover:from-orange-950/85 hover:to-rose-950/90 hover:border-orange-300/85 text-amber-200 hover:text-white font-display text-[11px] font-bold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_12px_rgba(249,115,22,0.22)]"
            >
              <span>🎬 Record Video</span>
            </button>
          )}

          <button
            type="button"
            onClick={startJudgeDemo}
            aria-pressed={demoActive}
            className={`flex h-8 items-center gap-1.5 px-2.5 rounded-md border font-display text-[11.5px] font-bold tracking-wide transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              demoActive
                ? 'bg-rose-950/85 hover:bg-rose-900/90 border-rose-400/75 text-rose-200 shadow-[0_0_12px_rgba(244,63,94,0.3)]'
                : 'bg-[#071021]/85 hover:bg-sky-950/80 border-sky-400/45 hover:border-sky-300/80 text-sky-200 hover:text-white'
            }`}
          >
            {demoActive ? (
              <>
                <Square className="w-2.5 h-2.5 fill-current text-rose-300 shrink-0" />
                <span>Stop Demo</span>
              </>
            ) : (
              <span>▶ Demo</span>
            )}
          </button>
        </div>
      </header>

      {/* Main 2-Tab Mission Control Workspace (No z-index on main so fixed mobile drawer sits above header cleanly) */}
      <main
        className={`no-print relative flex-1 flex flex-col lg:flex-row lg:items-start px-2 sm:px-3 pb-1.5 sm:pb-2 pt-0.5 max-w-[1840px] w-full mx-auto ${
          sidebarOpen ? 'gap-1.5 lg:gap-1.5' : 'gap-1.5 lg:gap-1'
        }`}
      >
        {/* Mobile Left-Edge Floating Slider Handle (Opens Left Controls Like Laptop) */}
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => {
              playTelemetryChirp(soundEnabled);
              setSidebarOpen(true);
            }}
            aria-label="Slide open left Mission Control bar"
            className="lg:hidden fixed left-0 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center justify-center gap-1 w-6 h-20 rounded-r-lg border border-l-0 border-sky-400/60 bg-gradient-to-r from-[#071121]/95 to-[#0D1E38]/95 text-white shadow-[4px_0_18px_rgba(0,0,0,0.75)] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 text-sky-300" />
            <span className="w-1 h-1 rounded-full bg-white/70" />
            <span className="w-1 h-1 rounded-full bg-white/70" />
          </button>
        )}

        {/* Mobile Slide-Over Backdrop (Sits Above Header cleanly) */}
        {sidebarOpen && (
          <div
            role="presentation"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden fixed inset-0 z-[55] bg-black/75 backdrop-blur-xs"
          />
        )}

        {/* Left Control & Planning Sidebar (Slide-Out Drawer Above Header on Mobile, Smooth Collapsible Column on Desktop) */}
        <aside
          aria-label="Mission Controls Sidebar"
          className={`flex flex-col gap-2 shrink-0 transition-all duration-300 ease-out fixed inset-y-0 left-0 z-[60] w-[304px] max-w-[86vw] overflow-y-auto bg-[#060B16] border-r border-sky-400/40 p-2.5 shadow-[14px_0_44px_rgba(0,0,0,0.95)] lg:static lg:inset-auto lg:z-auto lg:max-w-none lg:overflow-visible lg:bg-transparent lg:border-0 lg:p-0 lg:shadow-none ${
            sidebarOpen
              ? 'translate-x-0 pointer-events-auto lg:w-[286px] xl:w-[298px] lg:opacity-100'
              : '-translate-x-full pointer-events-none lg:translate-x-0 lg:w-0 lg:overflow-hidden lg:opacity-0'
          }`}
        >
          {/* Mobile Drawer Top Close Slider Header */}
          <div className="lg:hidden flex items-center justify-between pb-1.5 mb-0.5 border-b border-slate-800">
            <span className="font-display text-xs font-bold tracking-wider text-sky-300 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              MISSION CONTROLS
            </span>
            <button
              type="button"
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setSidebarOpen(false);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded border border-white/30 bg-slate-800/90 hover:bg-slate-700 text-white font-display text-[10.5px] font-bold cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>

          {/* Row 1: Earth Delay Pill */}
          <div className="hidden lg:grid grid-cols-1 gap-1.5 items-center">
            <div className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full ares-panel border border-sky-400/35 font-mono tabular-nums text-[9.5px] sm:text-[10px] font-semibold tracking-tight whitespace-nowrap">
              <SatelliteDish className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="text-slate-200">
                EARTH DELAY: <span className="text-orange-300">14m 18s</span>
                <span className="text-slate-500 mx-1" aria-hidden="true">•</span>
                <span className="text-emerald-300">AUTONOMOUS AI</span>
              </span>
            </div>
          </div>

          {/* Row 2: Visor HUD, SFX & ARES-AI Voice Toggles */}
          <div className="grid grid-cols-[1fr_auto_auto] gap-1.5 md:gap-2">
            <button
              type="button"
              onClick={() => {
                playTelemetryChirp(soundEnabled);
                setVisorHudActive((v) => !v);
              }}
              aria-pressed={visorHudActive}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border font-display text-[11px] md:text-xs font-bold tracking-wider transition-all whitespace-nowrap cursor-pointer ${
                visorHudActive
                  ? 'bg-gradient-to-r from-sky-500/30 to-cyan-500/20 border-sky-400/70 text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                  : 'ares-panel border-slate-700/80 text-slate-300 hover:text-white hover:border-sky-400/50'
              }`}
            >
              <ScanEye className={`w-3.5 h-3.5 ${visorHudActive ? 'text-sky-300' : 'text-sky-400'}`} />
              VISOR HUD
              <span
                className={`ml-0.5 font-mono text-[10px] ${
                  visorHudActive ? 'text-emerald-300' : 'text-slate-500'
                }`}
              >
                {visorHudActive ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playTelemetryChirp(true);
              }}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'Mute Mission Control Sound Effects' : 'Enable Mission Control Sound Effects'}
              title={soundEnabled ? 'Mission Control Audio: ON' : 'Mission Control Audio: MUTED'}
              className={`flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border font-mono text-[10.5px] md:text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                soundEnabled
                  ? 'ares-panel border-emerald-400/45 text-emerald-300 hover:border-emerald-400/80'
                  : 'ares-panel border-slate-700/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span>{soundEnabled ? 'SFX' : 'MUTE'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !voiceEnabled;
                setVoiceEnabled(next);
                playTelemetryChirp(soundEnabled);
                if (next) {
                  speakAresCallout('ARES AI voice telemetry online.', true);
                } else {
                  cancelAresSpeech();
                }
              }}
              aria-pressed={voiceEnabled}
              aria-label={voiceEnabled ? 'Disable ARES-AI Voice Callouts' : 'Enable ARES-AI Voice Callouts'}
              title="ARES-AI Voice Telemetry (Web Speech API)"
              className={`flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border font-mono text-[10.5px] md:text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                voiceEnabled
                  ? 'ares-panel border-sky-400/50 text-sky-300 hover:border-sky-300'
                  : 'ares-panel border-slate-700/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              {voiceEnabled ? (
                <Mic className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              ) : (
                <MicOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span>AI</span>
            </button>
          </div>

          {/* Landing Sector Telemetry, Diurnal Sol Clock & Click-Mode Control */}
          <section className="p-2 rounded-lg ares-panel space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="font-display text-xs font-bold tracking-wide">
                <span className="ares-text-metallic">SECTOR </span>
                <span className="ares-text-solar">BASELINE</span>
              </h1>
              <span className="font-mono tabular-nums text-[10px] font-semibold text-emerald-400">
                g = {MARS_GRAVITY_MS2.toFixed(2)} m/s²
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10.5px] font-mono tabular-nums border-t border-slate-700/60">
              <div>
                <div className="text-[9px] font-sans text-slate-400">Datum Elev</div>
                <div className="text-sky-300 font-semibold">{zone.datumElevationM} m</div>
              </div>
              <div>
                <div className="text-[9px] font-sans text-slate-400">Surface Temp</div>
                <div
                  className={`font-semibold ${
                    diurnalState.heaterActive ? 'text-cyan-300' : 'text-orange-300'
                  }`}
                >
                  {diurnalState.ambientTempC} °C
                </div>
              </div>
              <div>
                <div className="text-[9px] font-sans text-slate-400">Pressure</div>
                <div className="text-emerald-300 font-semibold">{zone.pressurePa} Pa</div>
              </div>
            </div>

            {/* Martian Diurnal Sol Clock & Suit Thermal Heating Status */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-700/60 font-mono tabular-nums text-[9.5px]">
              <button
                type="button"
                onClick={handleCycleSolTime}
                title="Cycle Martian Solar Time (Midday -20°C to Dusk -85°C)"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#050811]/90 border border-slate-700/80 hover:border-sky-400/60 text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sun className="w-3 h-3 text-amber-400 shrink-0" />
                <span>{diurnalState.lmstFormatted}</span>
              </button>
              <span
                className={`flex items-center gap-1 whitespace-nowrap ${
                  diurnalState.heaterActive ? 'text-amber-300 font-semibold' : 'text-slate-400'
                }`}
              >
                {diurnalState.heaterActive ? (
                  <>
                    <Flame className="w-3 h-3 text-orange-400 shrink-0" />
                    <span>Heater +{diurnalState.heaterWatts}W</span>
                  </>
                ) : (
                  <span>{diurnalState.phaseLabel} · Nominal</span>
                )}
              </span>
            </div>

            {/* Map Placement Mode Segmented Control */}
            <div className="pt-0.5">
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#04060B]/85 border border-slate-700/70">
                {(
                  [
                    {
                      id: 'set_start',
                      label: 'Start Base',
                      activeClass:
                        'bg-gradient-to-b from-sky-500/30 to-sky-600/20 text-sky-200 border border-sky-400/60 shadow-[0_0_10px_rgba(56,189,248,0.2)]',
                    },
                    {
                      id: 'set_target',
                      label: 'Waypoint',
                      activeClass:
                        'bg-gradient-to-b from-orange-500/30 to-orange-600/20 text-orange-200 border border-orange-400/60 shadow-[0_0_10px_rgba(249,115,22,0.2)]',
                    },
                    {
                      id: 'inspect',
                      label: 'Inspect',
                      activeClass:
                        'bg-gradient-to-b from-emerald-500/25 to-emerald-600/15 text-emerald-200 border border-emerald-400/55 shadow-[0_0_10px_rgba(34,197,94,0.18)]',
                    },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setClickMode(mode.id)}
                    className={`py-0.5 px-1.5 rounded text-[10.5px] font-display font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      clickMode === mode.id
                        ? mode.activeClass
                        : 'text-slate-400 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 4 Toggleable NASA Multi-Mission Data Layers (Compact 2x2 Matrix) */}
          <section
            className={`p-2 rounded-lg ares-panel space-y-1 transition-all ${
              demoStep === 1
                ? 'ring-2 ring-sky-400/80 shadow-[0_0_24px_rgba(56,189,248,0.3)]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold tracking-wide">
                <span className="ares-text-metallic">NASA MISSION </span>
                <span className="ares-text-solar">LAYERS</span>
              </h2>
              <span className="font-mono tabular-nums text-[10px] font-semibold text-emerald-400">
                {Object.values(activeLayers).filter(Boolean).length}/4 active
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  {
                    id: 'topography',
                    title: 'Topography',
                    source: 'MRO HiRISE · >25° hazard mask',
                    icon: Mountain,
                    iconColor: 'text-rose-400',
                    switchTrack: 'bg-gradient-to-r from-rose-500 to-orange-500',
                    activeBorder: 'border-rose-400/45 bg-[#151221]/85',
                  },
                  {
                    id: 'weather',
                    title: 'Weather & Dust',
                    source: 'InSight / MARCI · Wind & storm front',
                    icon: Wind,
                    iconColor: 'text-orange-400',
                    switchTrack: 'bg-gradient-to-r from-amber-400 to-orange-500',
                    activeBorder: 'border-orange-400/45 bg-[#16131D]/85',
                  },
                  {
                    id: 'radiation',
                    title: 'Radiation',
                    source: 'DONKI / RAD · Dose & shelters',
                    icon: Radiation,
                    iconColor: 'text-emerald-400',
                    switchTrack: 'bg-gradient-to-r from-emerald-400 to-green-500',
                    activeBorder: 'border-emerald-400/45 bg-[#0C1A1D]/85',
                  },
                  {
                    id: 'science',
                    title: 'Science & Ice',
                    source: 'Perseverance · Core & H₂O sites',
                    icon: FlaskConical,
                    iconColor: 'text-sky-400',
                    switchTrack: 'bg-gradient-to-r from-sky-400 to-blue-500',
                    activeBorder: 'border-sky-400/45 bg-[#0C1729]/85',
                  },
                ] as const
              ).map((layer) => {
                const Icon = layer.icon;
                const enabled = activeLayers[layer.id];
                return (
                  <button
                    key={layer.id}
                    type="button"
                    title={layer.source}
                    onClick={() => toggleLayer(layer.id)}
                    aria-pressed={enabled}
                    className={`w-full flex items-center justify-between gap-1 px-1.5 py-1 rounded-md border text-left transition-all cursor-pointer ${
                      enabled
                        ? `${layer.activeBorder} text-white`
                        : 'bg-[#05080F]/70 border-slate-800/80 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <Icon
                        className={`w-3 h-3 shrink-0 ${
                          enabled ? layer.iconColor : 'text-slate-500'
                        }`}
                      />
                      <span className="text-[9.5px] font-semibold truncate">{layer.title}</span>
                    </div>

                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors ${
                        enabled ? layer.switchTrack : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-full bg-white shadow transition-transform ${
                          enabled ? 'translate-x-3' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Comparative Route Planner (All 3 Route Cards 100% Visible) */}
          <section className="p-2 rounded-lg ares-panel space-y-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Route className="w-3.5 h-3.5 text-sky-400" />
                <h2 className="font-display text-xs font-bold tracking-wide">
                  <span className="ares-text-metallic">ROUTE </span>
                  <span className="ares-text-solar">PLANNER</span>
                </h2>
              </div>
              <span className="font-mono text-[9.5px] text-emerald-400 font-semibold">
                xEMU PLSS
              </span>
            </div>

            <div className="space-y-1.5">
              {(['safest', 'fastest', 'science'] as const).map((key) => {
                const route = comparativeRoutes[key];
                const isSelected = selectedStrategy === key && !hazardAlert?.active;
                const meta =
                  key === 'safest'
                    ? {
                        titleColor: 'text-emerald-300',
                        lineBg: 'bg-gradient-to-r from-emerald-400 to-green-500',
                        selectedClass:
                          'bg-[#0B1C1E]/90 border-emerald-400/75 shadow-[0_0_16px_rgba(16,185,129,0.18)]',
                      }
                    : key === 'fastest'
                    ? {
                        titleColor: 'text-sky-300',
                        lineBg: 'bg-gradient-to-r from-sky-400 to-blue-500',
                        selectedClass:
                          'bg-[#0C192C]/90 border-sky-400/75 shadow-[0_0_16px_rgba(56,189,248,0.18)]',
                      }
                    : {
                        titleColor: 'text-orange-300',
                        lineBg: 'bg-gradient-to-r from-amber-400 to-orange-500',
                        selectedClass:
                          'bg-[#1B141D]/90 border-orange-400/75 shadow-[0_0_16px_rgba(249,115,22,0.18)]',
                      };

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSelectedStrategy(key);
                      if (!hazardAlert?.active) {
                        setProgressRatio(0);
                        setIsSimulating(false);
                        setIsPaused(false);
                      }
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-md border text-left transition-all cursor-pointer ${
                      isSelected
                        ? meta.selectedClass
                        : 'bg-[#05080F]/75 border-slate-800/85 hover:border-slate-600'
                    } ${
                      demoStep === 2 && key === 'safest'
                        ? 'ring-2 ring-emerald-400/85 shadow-[0_0_24px_rgba(52,211,153,0.35)]'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex items-center gap-1.5 text-[11px] font-display font-bold tracking-wide ${meta.titleColor}`}
                      >
                        <span className={`inline-block w-2.5 h-1 rounded-full ${meta.lineBg}`} />
                        {route.label}
                        {key === 'science' && route.scienceTargetsVisited.length > 0 && (
                          <span className="text-[9.5px] font-mono text-amber-300 font-normal">
                            ({route.scienceTargetsVisited.length} POI)
                          </span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-white font-semibold">
                        {route.distanceKm.toFixed(2)} km
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1 pt-1 mt-1 border-t border-slate-700/60 font-mono tabular-nums text-[10px]">
                      <div>
                        <span className="text-slate-400 text-[8.5px] block leading-none">Time</span>
                        <span className="text-white font-medium">{route.walkTimeMinutes}m</span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[8.5px] block leading-none">O₂ Req</span>
                        <span
                          className={
                            route.oxygenRequiredPct > 75
                              ? 'text-orange-300 font-semibold'
                              : 'text-emerald-300 font-semibold'
                          }
                        >
                          {route.oxygenRequiredPct.toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[8.5px] block leading-none">Battery</span>
                        <span className="text-sky-300 font-semibold">
                          {route.batteryDrainPct.toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[8.5px] block leading-none">Slope</span>
                        <span
                          className={
                            route.peakSlopeDeg > SUIT_STEEP_SLOPE_THRESHOLD_DEG
                              ? 'text-rose-400 font-semibold'
                              : 'text-emerald-300 font-semibold'
                          }
                        >
                          {route.peakSlopeDeg.toFixed(1)}°
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Live Marswalk Simulation & Emergency Solar Storm Controls */}
          <section className="p-2.5 rounded-lg ares-panel space-y-1.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold tracking-wide">
                <span className="ares-text-metallic">EVA </span>
                <span className="ares-text-solar">EXECUTION</span>
              </h2>
              <div className="flex items-center gap-1 font-mono text-[10px]">
                {([10, 60, 120] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSimSpeedMultiplier(spd)}
                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                      simSpeedMultiplier === spd
                        ? 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleStartOrToggleSimulation}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-600 hover:from-sky-400 hover:via-cyan-400 hover:to-blue-500 border border-sky-300/45 shadow-[0_0_16px_rgba(14,165,233,0.32)] text-white font-display text-[11px] font-bold tracking-wider transition-all whitespace-nowrap cursor-pointer"
              >
                {isSimulating && !isPaused ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    PAUSE MARSWALK
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {isPaused ? 'RESUME MARSWALK' : 'SIMULATE MISSION'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => resetSimulation(false)}
                aria-label="Reset Marswalk simulation"
                className="p-1.5 rounded-md border border-sky-400/35 bg-gradient-to-b from-slate-800/80 to-slate-950/90 text-sky-200 hover:text-white hover:border-sky-400 transition-all cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleTriggerSolarStorm}
              className={`w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md font-display text-[11px] font-bold tracking-wider transition-all whitespace-nowrap cursor-pointer ${
                hazardAlert?.active
                  ? 'bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-500 hover:to-green-500 border border-emerald-300/45 shadow-[0_0_14px_rgba(34,197,94,0.3)] text-white'
                  : 'bg-gradient-to-r from-orange-600 via-amber-600 to-rose-600 hover:from-orange-500 hover:via-amber-500 hover:to-rose-500 border border-amber-300/45 shadow-[0_0_14px_rgba(249,115,22,0.3)] text-white'
              }`}
            >
              {hazardAlert?.active ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  CLEAR STORM ALERT &amp; RESET
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  TRIGGER SOLAR STORM ALERT
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleExportEvaPlan}
                className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border border-sky-400/35 bg-[#070C16]/85 hover:bg-sky-950/55 hover:border-sky-400/70 text-sky-200 hover:text-white font-display text-[10.5px] font-semibold tracking-wide transition-all whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3 h-3 text-sky-400 shrink-0" />
                {exportConfirmed ? 'EXPORTED' : 'Export .JSON'}
              </button>

              <button
                type="button"
                onClick={() => {
                  playTelemetryChirp(soundEnabled);
                  setMissionBriefOpen(true);
                }}
                className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-md border border-orange-400/35 bg-[#0E0B14]/85 hover:bg-orange-950/45 hover:border-orange-400/70 text-orange-200 hover:text-white font-display text-[10.5px] font-semibold tracking-wide transition-all whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3 h-3 text-orange-400 shrink-0" />
                Print Brief (PDF)
              </button>
            </div>
          </section>

          {/* Compact Buddy Crew & Sample Payload Brief (Utilizes Left Column Space Cleanly) */}
          <section className="p-2.5 rounded-lg ares-panel space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <h2 className="font-display text-xs font-bold tracking-wide">
                  <span className="ares-text-metallic">CREW </span>
                  <span className="ares-text-solar">BUDDY STATUS</span>
                </h2>
              </div>
              <span
                className={`font-mono tabular-nums text-[9.5px] font-semibold ${
                  eva2State.proximityWarning ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {eva2State.separationMeters} m sep
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-700/60 font-mono tabular-nums text-[10px]">
              <div>
                <div className="text-[8.5px] text-slate-400">EVA-1 O₂</div>
                <div className={remainingO2Pct < 25 ? 'text-rose-400 font-semibold' : 'text-cyan-300 font-semibold'}>
                  {remainingO2Pct.toFixed(0)}%
                </div>
              </div>
              <div>
                <div className="text-[8.5px] text-slate-400">EVA-2 O₂</div>
                <div className={eva2RemainingO2Pct < 25 ? 'text-rose-400 font-semibold' : 'text-violet-300 font-semibold'}>
                  {eva2RemainingO2Pct.toFixed(0)}%
                </div>
              </div>
              <div>
                <div className="text-[8.5px] text-slate-400">Cores</div>
                <div className="text-amber-300 font-semibold">
                  {collectedSamples.length} · {samplePayloadImpact.totalMassKg.toFixed(1)}kg
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handleToggleUmbilical}
                className={`flex-1 py-1 px-2 rounded border font-mono text-[9.5px] font-semibold transition-colors cursor-pointer ${
                  umbilicalShared
                    ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                    : 'bg-[#050811]/85 border-slate-700/80 hover:border-sky-400/50 text-slate-300'
                }`}
              >
                {umbilicalShared ? 'Umbilical: LINKED' : 'Buddy Umbilical'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('analytics')}
                className="py-1 px-2 rounded border border-orange-400/40 bg-[#0D0A14]/85 hover:border-orange-400 text-orange-200 font-mono text-[9.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Analytics →
              </button>
            </div>
          </section>
        </aside>

        {/* Desktop Professional Vertical Open/Close Slider Handle Between Left Bar & Mars Map */}
        <div className="hidden lg:flex shrink-0 self-stretch items-start pt-36">
          <button
            type="button"
            onClick={() => {
              playTelemetryChirp(soundEnabled);
              setSidebarOpen((v) => !v);
            }}
            aria-expanded={sidebarOpen}
            aria-label={sidebarOpen ? 'Collapse Left Control Bar' : 'Open Left Control Bar'}
            title={sidebarOpen ? 'Slide Close Controls Bar' : 'Slide Open Controls Bar'}
            className="sticky top-36 flex flex-col items-center justify-center gap-1.5 w-5 h-24 rounded-md border border-white/25 border-t-white/45 bg-gradient-to-b from-white/12 via-[#0A1324]/95 to-[#050912]/95 hover:from-sky-500/30 hover:border-sky-300/80 text-white shadow-[0_4px_14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.25)] transition-all cursor-pointer group"
          >
            <span className="w-1 h-1 rounded-full bg-white/50 group-hover:bg-sky-300" />
            {sidebarOpen ? (
              <ChevronLeft className="w-3.5 h-3.5 text-white group-hover:text-sky-200" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-sky-300 group-hover:text-white" />
            )}
            <span className="w-1 h-1 rounded-full bg-white/50 group-hover:bg-sky-300" />
          </button>
        </div>

        {/* Right Main Viewport: Fills remaining viewport space cleanly across Mobile, Tablet & Desktop */}
        <div className="order-2 lg:order-none flex-1 flex flex-col min-w-0 min-h-0">
          {activeTab === 'tactical' ? (
            <MarsMapCanvas
              zone={zone}
              activeLayers={activeLayers}
              clickMode={clickMode}
              startCoord={startCoord}
              targetCoord={targetCoord}
              routes={comparativeRoutes}
              selectedStrategy={selectedStrategy}
              emergencyRoute={emergencyRoute}
              hazardAlert={hazardAlert}
              uhfShadowGrid={uhfShadowGrid}
              astronautPos={{ x: interpolated.x, y: interpolated.y }}
              astronautHeadingRad={interpolated.headingRad}
              eva2Pos={{ x: eva2State.x, y: eva2State.y }}
              eva2HeadingRad={eva2State.headingRad}
              separationMeters={eva2State.separationMeters}
              umbilicalShared={umbilicalShared}
              scoutRover={{
                active: scoutRoverState.active,
                x: scoutRoverState.x,
                y: scoutRoverState.y,
                headingRad: scoutRoverState.headingRad,
                isClear: scoutRoverState.isClear,
                progressRatio: scoutRoverState.progressRatio,
                wheelSlipPct: scoutRoverState.hazcam.wheelSlipPct,
                pitchDeg: scoutRoverState.hazcam.pitchDeg,
                rollDeg: scoutRoverState.hazcam.rollDeg,
                relayActive: Boolean(commLinkStatus.relayActive),
                relayModeLabel: commLinkStatus.relayActive
                  ? 'ACTIVE · STRONG'
                  : commLinkStatus.status === 'SHADOW'
                  ? 'RELAY NEEDED'
                  : 'STANDBY',
                isMoving: scoutRoverState.isMoving,
              }}
              manualRoverTrail={manualRoverTrail}
              driveRoverActive={driveRoverActive}
              onToggleDriveRover={handleToggleDriveRover}
              onSetDriveInput={setDpadDir}
              isSimulating={isSimulating && !isPaused}
              visorHudActive={visorHudActive}
              remainingO2Pct={remainingO2Pct}
              heartRateBpm={heartRateBpm}
              metabolicKcalHr={metabolicKcalHr}
              collectedSamples={collectedSamples}
              nearbySciencePoi={nearbySciencePoi}
              onCollectSample={handleCollectSample}
              onMapClick={handleMapClick}
              onSelectTargetFromPoi={handleSelectTargetFromPoi}
              onPoiPing={() => playRadarPing(soundEnabled)}
              roverPhotos={roverPhotos}
              roverFeedStatus={roverPhotosStatus}
              liveStatusStrip={{
                o2Pct: remainingO2Pct,
                batteryPct: remainingBatteryPct,
                uhfStatus: commLinkStatus.status,
                uhfLabel: commLinkStatus.label,
                isSimulating,
                isPaused,
                hazardActive: Boolean(hazardAlert?.active),
                onToggleSimulation: handleStartOrToggleSimulation,
                onResetSimulation: () => resetSimulation(false),
                onTriggerSolarStorm: handleTriggerSolarStorm,
              }}
            />
          ) : (
            <TelemetryAnalyticsView
              zone={zone}
              activeRoute={activeRoute}
              emergencyRoute={emergencyRoute}
              hazardAlert={hazardAlert}
              progressRatio={progressRatio}
              currentDistanceKm={currentDistanceKm}
              currentRemainingKm={currentRemainingKm}
              currentElapsedMin={currentElapsedMin}
              liveLatLon={liveLatLon}
              interpolated={interpolated}
              liveCell={liveCell}
              metabolicKcalHr={metabolicKcalHr}
              heartRateBpm={heartRateBpm}
              remainingO2Pct={remainingO2Pct}
              remainingBatteryPct={remainingBatteryPct}
              eva2State={eva2State}
              eva2RemainingO2Pct={eva2RemainingO2Pct}
              eva2RemainingBatteryPct={eva2RemainingBatteryPct}
              eva2LagHold={eva2LagHold}
              umbilicalShared={umbilicalShared}
              onToggleBuddyLag={handleToggleBuddyLag}
              onToggleUmbilical={handleToggleUmbilical}
              diurnalState={diurnalState}
              solBaseHours={solBaseHours}
              onSelectSolHour={handleSelectSolHour}
              collectedSamples={collectedSamples}
              nearbySciencePoi={nearbySciencePoi}
              payloadMassKg={samplePayloadImpact.totalMassKg}
              extraKcalHr={samplePayloadImpact.extraKcalHr}
              o2RateMultiplier={samplePayloadImpact.o2RateMultiplier}
              onCollectSample={handleCollectSample}
              commLinkStatus={commLinkStatus}
              scoutRoverState={scoutRoverState}
              driveRoverActive={driveRoverActive}
              exportConfirmed={exportConfirmed}
              onExportJson={handleExportEvaPlan}
              onOpenPrintBrief={() => {
                playTelemetryChirp(soundEnabled);
                setMissionBriefOpen(true);
              }}
            />
          )}
        </div>
      </main>

      <div className="no-print">
        <HelmetVisorOverlay
          active={visorHudActive}
          elevationM={interpolated.elevationM}
          scoutStatusLabel={scoutRoverState.statusLabel}
          isHazardActive={Boolean(hazardAlert?.active)}
        />
      </div>

      <div className="no-print">
        <NasaDataSourcesDrawer
          open={dataDrawerOpen}
          onClose={() => setDataDrawerOpen(false)}
          donkiStatus={donkiStatus}
          donkiEvents={donkiEvents}
          onSyncDonki={queryLiveDonki}
        />
        <LiveMarsIntelDrawer
          open={marsIntelDrawerOpen}
          onClose={() => setMarsIntelDrawerOpen(false)}
          activeZoneId={zoneId}
          sectorDiurnalTempC={diurnalState.ambientTempC}
          roverPhotos={roverPhotos}
          roverFeedStatus={roverPhotosStatus}
          roverStats={roverStats}
          onRefreshRoverPhotos={() => void queryLivePerseverance()}
          onJumpToLandmark={handleJumpToLandmark}
        />
      </div>

      <MissionBriefModal
        open={missionBriefOpen}
        onClose={() => setMissionBriefOpen(false)}
        zone={zone}
        startCoord={startCoord}
        targetCoord={targetCoord}
        activeRoute={activeRoute}
        commLinkStatus={commLinkStatus}
        hazardAlert={hazardAlert}
        diurnalState={diurnalState}
        eva1O2Pct={remainingO2Pct}
        eva1BatteryPct={remainingBatteryPct}
        eva1HeartRateBpm={heartRateBpm}
        eva2O2Pct={eva2RemainingO2Pct}
        eva2BatteryPct={eva2RemainingBatteryPct}
        eva2HeartRateBpm={eva2State.heartRateBpm}
        separationMeters={eva2State.separationMeters}
        umbilicalShared={umbilicalShared}
        collectedSamples={collectedSamples}
        payloadMassKg={samplePayloadImpact.totalMassKg}
        donkiEvents={donkiEvents}
      />

      {/* Automated 12-Second Demo Guided Caption Bar */}
      {demoActive && demoStep !== null && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Demo Guided Showcase"
          className="no-print fixed bottom-3 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,660px)] rounded-xl bg-[#050914]/94 backdrop-blur-md border border-sky-400/50 shadow-[0_14px_40px_rgba(0,0,0,0.9),0_0_26px_rgba(56,189,248,0.24)] px-3.5 py-2.5"
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/45 font-mono tabular-nums text-[10px] font-bold text-sky-300 tracking-wider">
                DEMO · STEP {demoStep}/3
              </span>
              <span className="font-mono tabular-nums text-[11px] text-orange-300 font-semibold">
                {Math.max(0, 12 - demoElapsedMs / 1000).toFixed(1)}s
              </span>
            </div>

            <button
              type="button"
              onClick={() => stopJudgeDemo(true)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/55 text-rose-200 hover:text-white font-display text-[11px] font-bold tracking-wide transition-all cursor-pointer whitespace-nowrap"
            >
              <Square className="w-2.5 h-2.5 fill-current shrink-0" />
              Stop Demo
            </button>
          </div>

          <div className="text-xs sm:text-[13px] text-slate-100 leading-snug">
            {demoStep === 1 && (
              <>
                <span className="font-display font-bold text-sky-300">
                  1. NASA Mission Layers:{' '}
                </span>
                Activating MRO HiRISE Topography (&gt;25° hazard mask) &amp; DONKI/RAD Radiation
                overlays.
              </>
            )}
            {demoStep === 2 && (
              <>
                <span className="font-display font-bold text-emerald-300">
                  2. Safest Route &amp; xEMU Oxygen:{' '}
                </span>
                Selecting Safest Route, launching EVA-1 &amp; Scout Rover, and highlighting live
                xEMU Suit O₂ Reserve telemetry.
              </>
            )}
            {demoStep === 3 && (
              <>
                <span className="font-display font-bold text-orange-300">
                  3. Visor HUD &amp; Solar Storm Re-Routing:{' '}
                </span>
                Engaging Astronaut Visor HUD and triggering X2.4 Solar Storm Alert for autonomous
                shelter detour.
              </>
            )}
          </div>

          <div className="mt-2 h-1 w-full rounded-full bg-slate-800/95 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-400 via-emerald-400 to-orange-400 transition-[width] duration-100"
              style={{ width: `${Math.min(100, (demoElapsedMs / 12000) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Automated 35-Second Pitch Video Caption Banner */}
      <PitchCaptionBanner
        active={pitchActive}
        isRecording={pitchRecording}
        elapsedMs={pitchElapsedMs}
        onStop={() => stopPitchShowcase(true)}
      />

      {/* Non-intrusive Recording Status / Save Confirmation / Permission Notice */}
      {pitchNotice && (
        <div
          role="status"
          className={`no-print fixed top-14 right-3 z-[80] max-w-sm rounded-lg border px-3.5 py-2.5 shadow-[0_12px_34px_rgba(0,0,0,0.88)] backdrop-blur-md text-xs ${
            pitchNotice.kind === 'saved'
              ? 'bg-emerald-950/92 border-emerald-400/70 text-emerald-100'
              : 'bg-[#17090D]/95 border-rose-400/65 text-rose-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <span className="leading-snug font-medium">{pitchNotice.text}</span>
            <button
              type="button"
              onClick={() => setPitchNotice(null)}
              className="text-slate-300 hover:text-white font-mono text-[11px] shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
          {pitchNotice.canFallbackPreview && (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => launchPitchSequence(false)}
                className="px-2.5 py-1 rounded bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/60 text-sky-100 font-display text-[11px] font-bold cursor-pointer"
              >
                ▶ Run 35s Pitch Preview Only
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
