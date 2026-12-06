import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Compass,
  FlaskConical,
  Globe2,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Snowflake,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import { LANDING_ZONE_LIST } from '../data/marsZones';
import type { LandingZoneId, NormalizedCoord } from '../types/mars';
import { normToMarsLatLon, sampleCellAt } from '../utils/pathfinding';
import {
  computeMarsEphemeris,
  type PerseveranceMissionStats,
  type PerseverancePhoto,
} from '../utils/nasaMarsFeed';

interface LiveMarsIntelDrawerProps {
  open: boolean;
  onClose: () => void;
  activeZoneId: LandingZoneId;
  sectorDiurnalTempC: number;
  roverPhotos: PerseverancePhoto[];
  roverFeedStatus: 'idle' | 'loading' | 'live' | 'cached';
  roverStats: PerseveranceMissionStats;
  onRefreshRoverPhotos: () => void;
  onJumpToLandmark: (zoneId: LandingZoneId, targetCoord?: NormalizedCoord) => void;
}

export const LiveMarsIntelDrawer: React.FC<LiveMarsIntelDrawerProps> = ({
  open,
  onClose,
  activeZoneId,
  sectorDiurnalTempC,
  roverPhotos,
  roverFeedStatus,
  roverStats,
  onRefreshRoverPhotos,
  onJumpToLandmark,
}) => {
  const [selectedPhotoIdx, setSelectedPhotoIdx] = useState(0);
  const [failedImageIds, setFailedImageIds] = useState<Record<number, boolean>>({});
  const ephemeris = useMemo(() => computeMarsEphemeris(), []);

  if (!open) return null;

  const safeIdx = roverPhotos.length > 0 ? selectedPhotoIdx % roverPhotos.length : 0;
  const activePhoto = roverPhotos[safeIdx] ?? roverPhotos[0];
  const imgFailed = activePhoto ? Boolean(failedImageIds[activePhoto.id]) : false;

  const formatCoord = (lat: number, lon: number) => {
    const latLabel = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
    const lonLabel = `${lon.toFixed(2)}°E`;
    return `${latLabel}, ${lonLabel}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Live Mars Planetary Intel and Perseverance Landmarks"
    >
      <div className="w-full max-w-2xl h-full bg-[#060910] border-l border-sky-400/35 flex flex-col overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.92)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0A101D] border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Radio className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white tracking-wide truncate">
                LIVE MARS PLANETARY INTEL &amp; LANDMARKS
              </h2>
              <p className="font-mono text-[10.5px] text-slate-400 truncate">
                NASA Mars 2020 API · USGS Planetary Nomenclature · Atmospheric Telemetry
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Mars Intel drawer"
            className="p-1.5 rounded border border-slate-700/80 text-slate-400 hover:text-white hover:border-sky-400/70 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Mars Ephemeris & Atmospheric Telemetry Strip */}
          <section className="p-3.5 rounded-lg ares-panel border border-sky-500/30 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-display font-bold text-sky-300 tracking-wide">
                <Globe2 className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                <span>MARS EPHEMERIS &amp; ATMOSPHERIC TELEMETRY</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[10px] font-semibold border ${
                  ephemeris.dustSeasonAlert
                    ? 'bg-amber-950/75 border-amber-400/50 text-amber-200'
                    : 'bg-sky-950/75 border-sky-400/40 text-sky-200'
                }`}
              >
                Ls {ephemeris.solarLongitudeDeg}° · {ephemeris.seasonName}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums text-[11px]">
              <div className="p-2 rounded bg-[#070B14] border border-slate-800/90">
                <div className="text-[10px] text-slate-400">Mean Pressure</div>
                <div className="text-sky-300 font-semibold mt-0.5">
                  ~{ephemeris.globalMeanPressurePa} Pa avg
                </div>
              </div>
              <div className="p-2 rounded bg-[#070B14] border border-slate-800/90">
                <div className="text-[10px] text-slate-400">Atmosphere</div>
                <div className="text-amber-300 font-semibold mt-0.5">
                  CO₂ {ephemeris.co2Percent}% · Ar/N₂
                </div>
              </div>
              <div className="p-2 rounded bg-[#070B14] border border-slate-800/90">
                <div className="text-[10px] text-slate-400">Surface Gravity</div>
                <div className="text-emerald-300 font-semibold mt-0.5">
                  {ephemeris.gravityMs2} m/s² (0.38g)
                </div>
              </div>
              <div className="p-2 rounded bg-[#070B14] border border-slate-800/90">
                <div className="text-[10px] text-slate-400 flex items-center gap-1">
                  <Thermometer className="w-3 h-3 text-orange-400" />
                  <span>Diurnal Temp</span>
                </div>
                <div className="text-orange-300 font-semibold mt-0.5">
                  {sectorDiurnalTempC}°C · {ephemeris.oneWayLightDelayLabel} OWLT
                </div>
              </div>
            </div>
          </section>

          {/* Real NASA Perseverance Rover Photos & Traverse Stats */}
          <section className="p-4 rounded-lg bg-[#0B101B] border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-teal-400 shrink-0" />
                  <h3 className="font-display text-sm font-bold text-white">
                    Perseverance Mars 2020 — Live Surface Photos
                  </h3>
                </div>
                <div className="font-mono text-[10.5px] text-slate-400 mt-0.5">
                  api.nasa.gov/mars-photos/api/v1/rovers/perseverance/latest_photos
                </div>
              </div>

              <button
                type="button"
                onClick={onRefreshRoverPhotos}
                disabled={roverFeedStatus === 'loading'}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-teal-600/85 hover:bg-teal-500 disabled:opacity-60 text-white text-[11px] font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${roverFeedStatus === 'loading' ? 'animate-spin' : ''}`}
                />
                {roverFeedStatus === 'loading' ? 'Syncing JPL...' : 'Refresh JPL Photos'}
              </button>
            </div>

            {/* Perseverance Traverse Telemetry Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-[11px]">
              <div className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-800">
                <span className="text-slate-400 text-[10px] block">Mission Sol</span>
                <span className="text-teal-300 font-bold">
                  Sol {Math.max(roverStats.maxSol, ephemeris.perseveranceCurrentSol)}
                </span>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-800">
                <span className="text-slate-400 text-[10px] block">Jezero Odometer</span>
                <span className="text-white font-bold">{roverStats.traverseKm.toFixed(2)} km</span>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-800">
                <span className="text-slate-400 text-[10px] block">Core Samples</span>
                <span className="text-violet-300 font-bold">{roverStats.samplesSealed} Tubes Sealed</span>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-800">
                <span className="text-slate-400 text-[10px] block">NASA Feed</span>
                <span
                  className={`font-bold flex items-center gap-1 ${
                    roverFeedStatus === 'live' ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  {roverFeedStatus === 'live' ? 'LIVE JPL' : 'JPL ARCHIVE'}
                </span>
              </div>
            </div>

            {/* Selected Real Mars Photograph */}
            {activePhoto && (
              <div className="rounded-lg overflow-hidden border border-teal-500/35 bg-[#05080F]">
                <div className="relative h-52 sm:h-60 w-full bg-[#150B08] flex items-center justify-center overflow-hidden">
                  {!imgFailed ? (
                    <img
                      src={activePhoto.imgSrc}
                      alt={`NASA Perseverance Rover ${activePhoto.cameraName} Sol ${activePhoto.sol}`}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImageIds((prev) => ({ ...prev, [activePhoto.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#3A1B12] via-[#59291B] to-[#230E09] text-amber-200 font-mono text-xs p-4 text-center">
                      <Camera className="w-6 h-6 text-teal-300 mb-1.5" />
                      <div>NASA JPL {activePhoto.cameraFullName}</div>
                      <div className="text-[10.5px] text-slate-300 mt-1">
                        Sol {activePhoto.sol} · {activePhoto.earthDate} (Offline Fallback View)
                      </div>
                    </div>
                  )}

                  {/* Top Camera Telemetry Overlay */}
                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none font-mono text-[10px]">
                    <span className="px-2 py-0.5 rounded bg-black/80 border border-teal-400/50 text-teal-200 font-semibold">
                      SOL {activePhoto.sol} · {activePhoto.cameraName}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-black/80 border border-slate-600 text-slate-200">
                      {activePhoto.earthDate}
                    </span>
                  </div>
                </div>

                <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 text-[11px]">
                  <span className="text-slate-200 leading-snug flex-1 min-w-[200px]">
                    {activePhoto.caption}
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    {activePhoto.cameraFullName}
                  </span>
                </div>
              </div>
            )}

            {/* Thumbnail Switcher */}
            {roverPhotos.length > 1 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {roverPhotos.map((photo, idx) => {
                  const selected = idx === safeIdx;
                  const thumbFailed = Boolean(failedImageIds[photo.id]);
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => setSelectedPhotoIdx(idx)}
                      className={`group relative rounded overflow-hidden border text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-teal-400 ring-1 ring-teal-400/70'
                          : 'border-slate-700/80 hover:border-sky-400/70 opacity-80 hover:opacity-100'
                      }`}
                    >
                      <div className="h-12 w-full bg-[#1B0D09]">
                        {!thumbFailed ? (
                          <img
                            src={photo.imgSrc}
                            alt={`Sol ${photo.sol} ${photo.cameraName}`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImageIds((prev) => ({ ...prev, [photo.id]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-b from-[#5A2919] to-[#230E09]" />
                        )}
                      </div>
                      <div className="px-1 py-0.5 bg-[#060910] font-mono text-[9px] text-slate-300 truncate">
                        S{photo.sol} · {photo.cameraName.replace('FRONT_HAZCAM_', 'HAZ_')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Interactive Martian Sectors & Landmarks Explorer */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-orange-400 shrink-0" />
                <h3 className="font-display text-sm font-bold text-white">
                  Martian Sectors &amp; USGS Landmarks Explorer
                </h3>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                Click any landmark to jump on Tactical Map
              </span>
            </div>

            <div className="space-y-3">
              {LANDING_ZONE_LIST.map((z) => {
                const isActiveSector = z.id === activeZoneId;
                return (
                  <div
                    key={z.id}
                    className={`rounded-lg border p-3.5 space-y-2.5 transition-colors ${
                      isActiveSector
                        ? 'bg-[#0C1424] border-sky-400/65 shadow-[0_0_20px_rgba(56,189,248,0.14)]'
                        : 'bg-[#0A0E18] border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display font-bold text-sm text-white">
                            {z.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700 font-mono text-[10px] text-amber-300">
                            {z.craterDiameterLabel}
                          </span>
                          {isActiveSector && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 font-mono text-[9.5px] font-bold text-sky-300">
                              ACTIVE SECTOR
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-cyan-300 font-mono mt-0.5">
                          {z.nasaMissionStatus}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onJumpToLandmark(z.id);
                          onClose();
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600/85 hover:bg-sky-500 text-white font-display text-[11px] font-bold tracking-wide transition-colors cursor-pointer shrink-0"
                      >
                        <Navigation className="w-3 h-3 shrink-0" />
                        <span>Jump to Sector</span>
                      </button>
                    </div>

                    {/* NASA/USGS Planetary Stats Row */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-[10.5px] bg-[#060910]/90 p-2 rounded border border-slate-800/80">
                      <div>
                        <span className="text-slate-500 block text-[9.5px]">Mars Coordinates</span>
                        <span className="text-slate-200">
                          {formatCoord(z.centerLat, z.centerLon)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[9.5px]">MOLA Elevation</span>
                        <span className="text-slate-200">{z.datumElevationM} m</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[9.5px]">Local Pressure</span>
                        <span className="text-sky-300">
                          {z.pressurePa} Pa ({z.co2Pct}% CO₂)
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[9.5px]">GCR Baseline</span>
                        <span className="text-orange-300 flex items-center gap-1">
                          <Wind className="w-3 h-3 shrink-0" />
                          {z.baselineGcrMsVPerDay} mSv/d
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      <span className="text-slate-400 font-semibold">Geology:</span>{' '}
                      {z.geologicalComposition}.{' '}
                      <span className="text-slate-400">{z.historicalMissionDetail}</span>
                    </p>

                    {/* Quick-Jump Landmarks */}
                    <div className="pt-1 flex flex-wrap gap-1.5">
                      {z.scienceTargets.map((poi) => {
                        const geo = normToMarsLatLon(z, poi);
                        const cell = sampleCellAt(z, poi, null);
                        return (
                          <button
                            key={poi.id}
                            type="button"
                            onClick={() => {
                              onJumpToLandmark(z.id, { x: poi.x, y: poi.y });
                              onClose();
                            }}
                            title={`Inspect ${poi.name} on map (${geo.latFormatted}, ${geo.lonFormatted})`}
                            className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-700/85 hover:border-sky-400/75 bg-[#070B14] hover:bg-sky-950/55 text-[10.5px] font-mono text-slate-200 hover:text-white transition-colors cursor-pointer"
                          >
                            {poi.kind === 'water_ice' ? (
                              <Snowflake className="w-3 h-3 text-sky-400 shrink-0" />
                            ) : (
                              <FlaskConical className="w-3 h-3 text-violet-400 shrink-0" />
                            )}
                            <span>{poi.name}</span>
                            <span className="text-slate-500 text-[9.5px]">
                              ({cell.elevationM}m)
                            </span>
                            <MapPin className="w-2.5 h-2.5 text-orange-400 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
