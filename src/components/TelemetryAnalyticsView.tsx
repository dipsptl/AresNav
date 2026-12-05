import React from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  Bot,
  Clock,
  Compass,
  Download,
  Flame,
  FlaskConical,
  Link2,
  MapPin,
  Printer,
  Radiation,
  Radio,
  Snowflake,
  Sun,
  ThermometerSnowflake,
  Users,
} from 'lucide-react';
import type {
  CollectedSample,
  CommLinkStatus,
  ComputedRoute,
  LandingZone,
  ScienceTarget,
} from '../types/mars';
import type { DiurnalThermalState, RoverHazcamTelemetry } from '../utils/marsPhysics';
import type { HazardAlertState } from '../utils/pathfinding';
import { ElevationProfileChart } from './ElevationProfileChart';

interface TelemetryAnalyticsViewProps {
  zone: LandingZone;
  activeRoute: ComputedRoute;
  emergencyRoute: ComputedRoute | null;
  hazardAlert: HazardAlertState | null;
  progressRatio: number;
  currentDistanceKm: number;
  currentRemainingKm: number;
  currentElapsedMin: number;
  liveLatLon: { latFormatted: string; lonFormatted: string };
  interpolated: { elevationM: number; slopeDeg: number };
  liveCell: { windSpeedMs: number; radiationMsVPerHr: number };
  metabolicKcalHr: number;
  heartRateBpm: number;
  remainingO2Pct: number;
  remainingBatteryPct: number;
  eva2State: {
    heartRateBpm: number;
    separationMeters: number;
    proximityWarning: boolean;
  };
  eva2RemainingO2Pct: number;
  eva2RemainingBatteryPct: number;
  eva2LagHold: boolean;
  umbilicalShared: boolean;
  onToggleBuddyLag: () => void;
  onToggleUmbilical: () => void;
  diurnalState: DiurnalThermalState;
  solBaseHours: number;
  onSelectSolHour: (hour: number) => void;
  collectedSamples: CollectedSample[];
  nearbySciencePoi: ScienceTarget | null;
  payloadMassKg: number;
  extraKcalHr: number;
  o2RateMultiplier: number;
  onCollectSample: (target: ScienceTarget) => void;
  commLinkStatus: CommLinkStatus;
  scoutRoverState: {
    active: boolean;
    isClear: boolean;
    statusLabel: string;
    slopeDeg: number;
    hazcam: RoverHazcamTelemetry;
  };
  driveRoverActive: boolean;
  exportConfirmed: boolean;
  onExportJson: () => void;
  onOpenPrintBrief: () => void;
}

const SOL_PRESETS = [
  { hour: 13.5, label: '13:30 Midday' },
  { hour: 16.5, label: '16:30 Afternoon' },
  { hour: 18.8, label: '18:48 Dusk' },
  { hour: 21.0, label: '21:00 Night' },
] as const;

export const TelemetryAnalyticsView: React.FC<TelemetryAnalyticsViewProps> = ({
  zone,
  activeRoute,
  emergencyRoute,
  hazardAlert,
  progressRatio,
  currentDistanceKm,
  currentRemainingKm,
  currentElapsedMin,
  liveLatLon,
  interpolated,
  liveCell,
  metabolicKcalHr,
  heartRateBpm,
  remainingO2Pct,
  remainingBatteryPct,
  eva2State,
  eva2RemainingO2Pct,
  eva2RemainingBatteryPct,
  eva2LagHold,
  umbilicalShared,
  onToggleBuddyLag,
  onToggleUmbilical,
  diurnalState,
  solBaseHours,
  onSelectSolHour,
  collectedSamples,
  nearbySciencePoi,
  payloadMassKg,
  extraKcalHr,
  o2RateMultiplier,
  onCollectSample,
  commLinkStatus,
  scoutRoverState,
  driveRoverActive,
  exportConfirmed,
  onExportJson,
  onOpenPrintBrief,
}) => {
  const displayRoute = hazardAlert?.active && emergencyRoute ? emergencyRoute : activeRoute;

  return (
    <div className="flex-1 flex flex-col gap-2.5 lg:h-full lg:min-h-0 lg:overflow-y-auto pr-0.5">
      {/* Top Flight Summary & NASA Flight Plan Export Bar */}
      <section className="p-3 rounded-lg ares-panel border border-sky-400/25 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Compass className="w-4 h-4 text-sky-400 shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold ares-text-metallic">
              {zone.name} · {displayRoute.label}
            </h2>
            <span className="text-slate-500" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-xs text-sky-300">
              {liveLatLon.latFormatted}, {liveLatLon.lonFormatted}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums text-[11px] text-slate-300">
            <span className="flex items-center gap-1">
              <MapPin className="w-3 h-3 text-sky-400" />
              {currentDistanceKm.toFixed(2)} / {displayRoute.distanceKm.toFixed(2)} km ({currentRemainingKm.toFixed(2)} km left)
            </span>
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3 text-orange-400" />
              {Math.round(currentElapsedMin)} / {displayRoute.walkTimeMinutes} min
            </span>
            <span className="flex items-center gap-1">
              <Radiation className="w-3 h-3 text-emerald-400" />
              {liveCell.radiationMsVPerHr.toFixed(3)} mSv/h · Dose {displayRoute.cumulativeDoseMsV.toFixed(2)} mSv
            </span>
            <span
              className={`flex items-center gap-1 font-semibold ${
                commLinkStatus.status === 'STRONG' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              <Radio className="w-3 h-3" />
              {commLinkStatus.label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportJson}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-sky-400/40 bg-[#070C16]/90 hover:bg-sky-950/60 hover:border-sky-300 text-sky-200 hover:text-white font-display text-xs font-semibold tracking-wide transition-all whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>{exportConfirmed ? 'JSON Exported' : 'Export .JSON'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPrintBrief}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500 border border-orange-300/50 shadow-[0_0_16px_rgba(249,115,22,0.28)] text-white font-display text-xs font-bold tracking-wide transition-all whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>Print NASA Flight Plan (PDF)</span>
          </button>
        </div>
      </section>

      {/* Full-Space Traverse Elevation & Slope Profile Chart */}
      <section className="p-3 rounded-lg ares-panel border border-sky-400/20 space-y-2 shrink-0">
        <ElevationProfileChart
          route={displayRoute}
          progressRatio={progressRatio}
          isEmergency={Boolean(hazardAlert?.active)}
          heightClassName="h-[205px] xl:h-[235px]"
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-700/60 font-mono tabular-nums text-[11px]">
          <div>
            <span className="text-slate-400 text-[10px] block">Live Elevation</span>
            <span className="text-sky-300 font-bold text-sm">{interpolated.elevationM} m</span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">Current / Peak Slope</span>
            <span
              className={`font-bold text-sm ${
                displayRoute.peakSlopeDeg > 25 ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {interpolated.slopeDeg.toFixed(1)}° / {displayRoute.peakSlopeDeg.toFixed(1)}°
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">Segments &gt;25° Limit</span>
            <span
              className={`font-bold text-sm ${
                displayRoute.steepSegmentsCount > 0 ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {displayRoute.steepSegmentsCount}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-[10px] block">Wind Speed</span>
            <span className="text-orange-300 font-bold text-sm">
              {liveCell.windSpeedMs.toFixed(1)} m/s
            </span>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column Analytics: Dual-Astronaut Vitals + PIXL/SHERLOC Scanner & Sol Thermal Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 shrink-0 pb-1">
        {/* Dual-Astronaut Buddy System Vitals (EVA-1 + EVA-2) */}
        <section className="xl:col-span-6 p-3 rounded-lg ares-panel border border-sky-400/20 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users
                className={`w-4 h-4 shrink-0 ${
                  eva2State.proximityWarning ? 'text-amber-400' : 'text-violet-400'
                }`}
              />
              <h3 className="font-display text-xs sm:text-sm font-bold ares-text-metallic">
                EVA-1 &amp; EVA-2 Buddy System Vitals
              </h3>
            </div>

            <div className="flex items-center gap-1.5 font-mono text-[10.5px]">
              {eva2State.proximityWarning ? (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/70 text-amber-200 font-bold flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" />
                  PROXIMITY WARNING ({eva2State.separationMeters}m)
                </span>
              ) : (
                <span className="text-emerald-300 font-semibold">
                  Tether {eva2State.separationMeters}m Nominal
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* EVA-1 Commander */}
            <div className="p-2.5 rounded-md bg-[#060B15]/90 border border-cyan-500/35 space-y-2">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                <span className="font-display text-xs font-bold text-cyan-300">
                  EVA-1 · Commander
                </span>
                <span className="font-mono tabular-nums text-[11px] text-orange-300 flex items-center gap-1">
                  <Activity className="w-3 h-3" />
                  {heartRateBpm} BPM
                </span>
              </div>

              <div className="space-y-1.5 font-mono tabular-nums text-xs">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">xEMU Suit O₂</span>
                    <span
                      className={
                        remainingO2Pct < 25 ? 'text-rose-400 font-bold' : 'text-emerald-300 font-bold'
                      }
                    >
                      {remainingO2Pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        remainingO2Pct < 25 ? 'bg-rose-500' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${remainingO2Pct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">PLSS Battery</span>
                    <span
                      className={
                        remainingBatteryPct < 25 ? 'text-orange-400 font-bold' : 'text-sky-300 font-bold'
                      }
                    >
                      {remainingBatteryPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        remainingBatteryPct < 25 ? 'bg-orange-500' : 'bg-sky-400'
                      }`}
                      style={{ width: `${remainingBatteryPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex justify-between text-[11px] pt-1 border-t border-slate-800/80 text-slate-300">
                  <span className="text-slate-400">Metabolic Load</span>
                  <span className="text-emerald-300 font-semibold">{metabolicKcalHr} kcal/h</span>
                </div>
              </div>
            </div>

            {/* EVA-2 Science Specialist */}
            <div className="p-2.5 rounded-md bg-[#060B15]/90 border border-violet-500/35 space-y-2">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                <span className="font-display text-xs font-bold text-violet-300">
                  EVA-2 · Science Spec.
                </span>
                <span className="font-mono tabular-nums text-[11px] text-orange-300 flex items-center gap-1">
                  <Activity className="w-3 h-3" />
                  {eva2State.heartRateBpm} BPM
                </span>
              </div>

              <div className="space-y-1.5 font-mono tabular-nums text-xs">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">xEMU Suit O₂</span>
                    <span
                      className={
                        eva2RemainingO2Pct < 25 ? 'text-rose-400 font-bold' : 'text-emerald-300 font-bold'
                      }
                    >
                      {eva2RemainingO2Pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        eva2RemainingO2Pct < 25 ? 'bg-rose-500' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${eva2RemainingO2Pct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">PLSS Battery</span>
                    <span
                      className={
                        eva2RemainingBatteryPct < 25 ? 'text-orange-400 font-bold' : 'text-sky-300 font-bold'
                      }
                    >
                      {eva2RemainingBatteryPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        eva2RemainingBatteryPct < 25 ? 'bg-orange-500' : 'bg-sky-400'
                      }`}
                      style={{ width: `${eva2RemainingBatteryPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex justify-between text-[11px] pt-1 border-t border-slate-800/80 text-slate-300">
                  <span className="text-slate-400">Buddy Tether</span>
                  <span
                    className={
                      eva2State.proximityWarning
                        ? 'text-amber-300 font-semibold'
                        : 'text-violet-300 font-semibold'
                    }
                  >
                    {eva2State.separationMeters} m
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-700/60">
            <span className="text-[11px] text-slate-400">
              Emergency crew equalization &amp; tether spacing controls
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleBuddyLag}
                className="px-2.5 py-1 rounded border border-slate-600 hover:border-amber-400/70 text-slate-200 hover:text-amber-200 font-mono text-[11px] transition-colors cursor-pointer"
              >
                {eva2LagHold ? 'Regroup EVA-2' : 'Test Lag >100m'}
              </button>
              <button
                type="button"
                onClick={onToggleUmbilical}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                  umbilicalShared
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                    : eva2RemainingO2Pct < 35 || remainingO2Pct < 35
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'border-sky-400/50 text-sky-300 hover:border-sky-300'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                <span>{umbilicalShared ? 'Umbilical O₂ Shared' : 'Share O₂ Umbilical'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: PIXL/SHERLOC Core Sample Scanner + Sol Thermal Cycle Breakdown */}
        <div className="xl:col-span-6 flex flex-col gap-2.5">
          {/* PIXL / SHERLOC Core Sample Scanner & Payload Physics */}
          <section className="p-3 rounded-lg ares-panel border border-violet-400/25 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-violet-400 shrink-0" />
                <h3 className="font-display text-xs sm:text-sm font-bold ares-text-metallic">
                  PIXL / SHERLOC Core Sample Scanner
                </h3>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-violet-300 font-semibold">
                {collectedSamples.length} Logged · +{payloadMassKg.toFixed(1)} kg · +{extraKcalHr} kcal/h · ×{o2RateMultiplier.toFixed(2)} O₂
              </span>
            </div>

            {nearbySciencePoi && (
              <button
                type="button"
                onClick={() => onCollectSample(nearbySciencePoi)}
                className="w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-md bg-violet-950/90 hover:bg-violet-900 border border-violet-400/75 text-violet-100 font-mono text-xs font-semibold transition-all cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                <span>
                  Extract Core at {nearbySciencePoi.name} ({nearbySciencePoi.instrument}) · +2.5 kg
                </span>
              </button>
            )}

            {collectedSamples.length > 0 ? (
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto pr-1">
                {collectedSamples.map((sample) => (
                  <div
                    key={sample.targetId}
                    className="p-2 rounded bg-[#060B15]/90 border border-emerald-500/35 font-mono text-[10.5px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-emerald-300 font-semibold">
                      <span>{sample.name} ({sample.instrument})</span>
                      <span>+{sample.massKg.toFixed(1)} kg · {sample.collectedAtLmst}</span>
                    </div>
                    <div className="text-slate-200">{sample.biosignatureReading}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {zone.scienceTargets.slice(0, 4).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#060B15]/85 border border-slate-800 font-mono text-[10px] text-slate-300"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      {t.kind === 'water_ice' ? (
                        <Snowflake className="w-3 h-3 text-sky-400 shrink-0" />
                      ) : (
                        <FlaskConical className="w-3 h-3 text-violet-400 shrink-0" />
                      )}
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="text-slate-500 shrink-0">{t.instrument}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Martian Diurnal Sol Thermal Cycle & Scout Rover Diagnostics */}
          <section className="p-3 rounded-lg ares-panel border border-orange-400/20 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="font-display text-xs sm:text-sm font-bold ares-text-metallic">
                  Sol Thermal Cycle &amp; Rover Relay
                </h3>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-sky-300">
                {diurnalState.lmstFormatted}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-xs">
              <div className="p-2 rounded bg-[#060B15]/85 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Surface Temp</span>
                <span
                  className={`font-bold text-sm ${
                    diurnalState.heaterActive ? 'text-cyan-300' : 'text-orange-300'
                  }`}
                >
                  {diurnalState.ambientTempC} °C
                </span>
              </div>
              <div className="p-2 rounded bg-[#060B15]/85 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Suit Thermal</span>
                <span
                  className={`font-bold text-sm flex items-center gap-1 ${
                    diurnalState.heaterActive ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {diurnalState.heaterActive ? (
                    <>
                      <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                      +{diurnalState.heaterWatts}W
                    </>
                  ) : (
                    <>
                      <ThermometerSnowflake className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Nominal
                    </>
                  )}
                </span>
              </div>
              <div className="p-2 rounded bg-[#060B15]/85 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">PLSS Drain Mult</span>
                <span className="text-sky-300 font-bold text-sm">
                  ×{diurnalState.batteryDrainMultiplier.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1">
                {SOL_PRESETS.map((preset) => {
                  const active = Math.abs(solBaseHours - preset.hour) < 0.6;
                  return (
                    <button
                      key={preset.hour}
                      type="button"
                      onClick={() => onSelectSolHour(preset.hour)}
                      className={`px-2 py-1 rounded border font-mono text-[10px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 font-semibold'
                          : 'border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 font-mono tabular-nums text-[10.5px] text-slate-300">
                <Bot className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                <span>
                  {driveRoverActive ? 'Manual Teleop' : scoutRoverState.statusLabel} · Slip{' '}
                  {scoutRoverState.hazcam.wheelSlipPct.toFixed(1)}% · P/R{' '}
                  {scoutRoverState.hazcam.pitchDeg.toFixed(1)}°/
                  {scoutRoverState.hazcam.rollDeg.toFixed(1)}°
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
