import React from 'react';
import { FileText, Printer, X } from 'lucide-react';
import { MARS_GRAVITY_MS2, SUIT_STEEP_SLOPE_THRESHOLD_DEG } from '../data/marsZones';
import type {
  CollectedSample,
  CommLinkStatus,
  ComputedRoute,
  DonkiFlareEvent,
  LandingZone,
  NormalizedCoord,
} from '../types/mars';
import type { DiurnalThermalState } from '../utils/marsPhysics';
import { type HazardAlertState, normToMarsLatLon } from '../utils/pathfinding';

interface MissionBriefModalProps {
  open: boolean;
  onClose: () => void;
  zone: LandingZone;
  startCoord: NormalizedCoord;
  targetCoord: NormalizedCoord;
  activeRoute: ComputedRoute;
  commLinkStatus: CommLinkStatus;
  hazardAlert: HazardAlertState | null;
  diurnalState: DiurnalThermalState;
  eva1O2Pct: number;
  eva1BatteryPct: number;
  eva1HeartRateBpm: number;
  eva2O2Pct: number;
  eva2BatteryPct: number;
  eva2HeartRateBpm: number;
  separationMeters: number;
  umbilicalShared: boolean;
  collectedSamples: CollectedSample[];
  payloadMassKg: number;
  donkiEvents: DonkiFlareEvent[];
}

export const MissionBriefModal: React.FC<MissionBriefModalProps> = ({
  open,
  onClose,
  zone,
  startCoord,
  targetCoord,
  activeRoute,
  commLinkStatus,
  hazardAlert,
  diurnalState,
  eva1O2Pct,
  eva1BatteryPct,
  eva1HeartRateBpm,
  eva2O2Pct,
  eva2BatteryPct,
  eva2HeartRateBpm,
  separationMeters,
  umbilicalShared,
  collectedSamples,
  payloadMassKg,
  donkiEvents,
}) => {
  if (!open) return null;

  const startLatLon = normToMarsLatLon(zone, startCoord);
  const targetLatLon = normToMarsLatLon(zone, targetCoord);
  const o2SafetyMarginPct = Number((Math.min(eva1O2Pct, eva2O2Pct) - 20).toFixed(1));
  const batterySafetyMarginPct = Number((Math.min(eva1BatteryPct, eva2BatteryPct) - 20).toFixed(1));
  const slopeMarginDeg = Number(
    (SUIT_STEEP_SLOPE_THRESHOLD_DEG - activeRoute.peakSlopeDeg).toFixed(1)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-6 overflow-y-auto print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="NASA JPL EVA Flight Plan Report"
    >
      <div className="print-report-sheet w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-xl bg-white text-slate-900 shadow-2xl border border-slate-300">
        {/* Top Action Bar (Hidden when Printing) */}
        <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-3 bg-slate-900 text-white border-b border-slate-700">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-sky-400" />
            <span className="font-display text-sm font-bold tracking-wide">
              NASA JPL EVA Flight Rule Summary · Print Preview
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-display text-xs font-bold tracking-wide transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Mission Brief"
              className="p-1.5 rounded-md border border-slate-600 text-slate-300 hover:text-white hover:border-slate-400 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Official JPL Flight Plan Sheet */}
        <div className="p-6 sm:p-8 space-y-5 text-xs leading-relaxed">
          {/* Document Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-slate-900">
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-600">
                NATIONAL AERONAUTICS AND SPACE ADMINISTRATION · JET PROPULSION LABORATORY
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-950 tracking-tight mt-0.5">
                ARESNAV EVA FLIGHT RULE SUMMARY &amp; MISSION BRIEF
              </h2>
              <div className="text-xs text-slate-700 mt-0.5">
                Sector: <strong>{zone.name}</strong> ({zone.regionSubtitle}) ·{' '}
                {zone.missionReference}
              </div>
            </div>
            <div className="font-mono tabular-nums text-right text-[11px] bg-slate-100 border border-slate-300 rounded px-3 py-2">
              <div className="font-bold text-slate-900">DOC ID: JPL-EVA-142-{zone.id.toUpperCase()}</div>
              <div>{diurnalState.lmstFormatted}</div>
              <div>Earth Delay: 14m 18s (1-Way)</div>
            </div>
          </div>

          {/* Section 1: Route Metrics & Margins */}
          <div>
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-300 pb-1 mb-2.5">
              1. Traverse Plan, Coordinates &amp; Engineering Safety Margins
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
              <div className="p-2.5 rounded border border-slate-300 bg-slate-50">
                <div className="text-[10px] text-slate-500 uppercase">Active Strategy</div>
                <div className="font-bold text-slate-900 mt-0.5">{activeRoute.label}</div>
                <div className="text-[10px] text-slate-600">
                  {activeRoute.distanceKm.toFixed(2)} km · {activeRoute.walkTimeMinutes} min
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-300 bg-slate-50">
                <div className="text-[10px] text-slate-500 uppercase">Peak Slope Margin</div>
                <div
                  className={`font-bold mt-0.5 ${
                    slopeMarginDeg < 0 ? 'text-rose-700' : 'text-emerald-700'
                  }`}
                >
                  {activeRoute.peakSlopeDeg.toFixed(1)}° / {SUIT_STEEP_SLOPE_THRESHOLD_DEG}° max
                </div>
                <div className="text-[10px] text-slate-600">
                  Margin: {slopeMarginDeg >= 0 ? `+${slopeMarginDeg}°` : `${slopeMarginDeg}° EXCEEDED`}
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-300 bg-slate-50">
                <div className="text-[10px] text-slate-500 uppercase">UHF Comm Link (LOS)</div>
                <div
                  className={`font-bold mt-0.5 ${
                    commLinkStatus.status === 'STRONG' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {commLinkStatus.label}
                </div>
                <div className="text-[10px] text-slate-600">
                  RF Strength: {commLinkStatus.signalStrengthPct}%
                </div>
              </div>
              <div className="p-2.5 rounded border border-slate-300 bg-slate-50">
                <div className="text-[10px] text-slate-500 uppercase">Thermal Environment</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {diurnalState.ambientTempC}°C ({diurnalState.phaseLabel})
                </div>
                <div className="text-[10px] text-slate-600">
                  {diurnalState.heaterActive
                    ? `PLSS Heater ON (${diurnalState.heaterWatts} W)`
                    : 'Nominal Passive Thermal'}
                </div>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-slate-700">
              <div>
                <strong>Start Base (EVA-1/2):</strong> {startLatLon.latFormatted},{' '}
                {startLatLon.lonFormatted} · Datum {zone.datumElevationM} m · g = {MARS_GRAVITY_MS2} m/s²
              </div>
              <div>
                <strong>Target Waypoint:</strong> {targetLatLon.latFormatted},{' '}
                {targetLatLon.lonFormatted} · Est Dose {activeRoute.cumulativeDoseMsV.toFixed(3)} mSv
              </div>
            </div>
          </div>

          {/* Section 2: Dual-Astronaut Crew Life-Support */}
          <div>
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-300 pb-1 mb-2.5">
              2. Dual-Astronaut Buddy System &amp; PLSS Reserve Margins
            </h3>
            <table className="w-full border-collapse font-mono tabular-nums text-[11px]">
              <thead>
                <tr className="bg-slate-100 text-slate-700 text-left">
                  <th className="p-2 border border-slate-300">Crew Callsign</th>
                  <th className="p-2 border border-slate-300">Suit O₂ Reserve</th>
                  <th className="p-2 border border-slate-300">PLSS Battery</th>
                  <th className="p-2 border border-slate-300">Heart Rate</th>
                  <th className="p-2 border border-slate-300">Flight Rule Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-2 border border-slate-300 font-bold">EVA-1 · Commander</td>
                  <td className="p-2 border border-slate-300">{eva1O2Pct.toFixed(1)}%</td>
                  <td className="p-2 border border-slate-300">{eva1BatteryPct.toFixed(1)}%</td>
                  <td className="p-2 border border-slate-300">{eva1HeartRateBpm} BPM</td>
                  <td className="p-2 border border-slate-300">
                    {eva1O2Pct < 25 ? 'CRITICAL O₂' : 'NOMINAL'}
                  </td>
                </tr>
                <tr>
                  <td className="p-2 border border-slate-300 font-bold">EVA-2 · Science Spec.</td>
                  <td className="p-2 border border-slate-300">{eva2O2Pct.toFixed(1)}%</td>
                  <td className="p-2 border border-slate-300">{eva2BatteryPct.toFixed(1)}%</td>
                  <td className="p-2 border border-slate-300">{eva2HeartRateBpm} BPM</td>
                  <td className="p-2 border border-slate-300">
                    {eva2O2Pct < 25 ? 'CRITICAL O₂' : 'NOMINAL'}
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] text-slate-700">
              <span>
                <strong>Buddy Separation:</strong> {Math.round(separationMeters)} m{' '}
                {separationMeters > 100 ? '(WARNING: >100 m limit)' : '(Within 100 m rule)'}
              </span>
              <span>
                <strong>Umbilical Share:</strong> {umbilicalShared ? 'ACTIVE (O₂ Equalized)' : 'Standby'}
              </span>
              <span>
                <strong>Reserve Margin (above 20% abort floor):</strong> O₂{' '}
                {o2SafetyMarginPct >= 0 ? `+${o2SafetyMarginPct}%` : `${o2SafetyMarginPct}%`} · Batt{' '}
                {batterySafetyMarginPct >= 0
                  ? `+${batterySafetyMarginPct}%`
                  : `${batterySafetyMarginPct}%`}
              </span>
            </div>
          </div>

          {/* Section 3: Hazards, Weather & Autonomous Contingencies */}
          <div>
            <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-300 pb-1 mb-2.5">
              3. Hazards, Space Weather (DONKI) &amp; Autonomous Contingency Rules
            </h3>
            <ul className="list-disc pl-5 space-y-1 text-slate-800">
              <li>
                <strong>Solar Storm / SEP Contingency:</strong>{' '}
                {hazardAlert?.active ? (
                  <span className="text-rose-700 font-semibold">
                    ACTIVE {hazardAlert.flareClass} ALERT ({hazardAlert.peakDoseMsVPerHr} mSv/h,{' '}
                    +{hazardAlert.windSurgeMs} m/s squall). Diverting to{' '}
                    {activeRoute.targetShelter?.name ?? 'Lava Tube Shelter'}.
                  </span>
                ) : (
                  'No active surface storm squall. Nearest basalt shelter indexed for autonomous 28m 36s round-trip delay bypass.'
                )}
              </li>
              <li>
                <strong>Latest NASA DONKI Log:</strong>{' '}
                {donkiEvents[0]
                  ? `${donkiEvents[0].classType} Flare (${donkiEvents[0].beginTime}, ${donkiEvents[0].sourceLocation}) — ${donkiEvents[0].note}`
                  : 'Nominal quiet solar conditions.'}
              </li>
              <li>
                <strong>Collected Geological Payload:</strong> {collectedSamples.length} core
                samples ({payloadMassKg.toFixed(1)} kg total added suit mass).
                {collectedSamples.length > 0 &&
                  ` Sites: ${collectedSamples.map((s) => s.name).join(', ')}.`}
              </li>
            </ul>
          </div>

          {/* Footer Sign-off */}
          <div className="pt-3 border-t border-slate-300 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
            <span>FLIGHT DIRECTOR CLEARANCE: ARES-AI AUTONOMOUS VERIFIED</span>
            <span>GENERATED BY ARESNAV MISSION PLANNER · PRINT READY</span>
          </div>
        </div>
      </div>
    </div>
  );
};
