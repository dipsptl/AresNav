import type { CollectedSample, LandingZone, NormalizedCoord, ScienceTarget } from '../types/mars';
import { type HazardAlertState, sampleCellAt, sampleElevationBilinear } from './pathfinding';

export const SAMPLE_MASS_KG = 2.5;
export const COLD_THRESHOLD_C = -55;

export interface DiurnalThermalState {
  solNumber: number;
  lmstHours: number; // 0..24.66
  lmstFormatted: string;
  phaseLabel: 'MIDDAY' | 'AFTERNOON' | 'DUSK' | 'NIGHTFALL';
  ambientTempC: number;
  heaterActive: boolean;
  heaterWatts: number;
  batteryDrainMultiplier: number;
}

/**
 * Models the Martian Sol diurnal cycle (24h 39m 35s) and ambient temperature swing
 * from ~ -20°C at solar midday (13:30 LMST) to ~ -85°C at dusk/nightfall.
 * Below -55°C, xEMU active suit thermal heating increases PLSS battery drain.
 */
export function computeDiurnalMarsState(
  lmstHoursInput: number,
  sectorTempOffsetC: number
): DiurnalThermalState {
  const solLengthHours = 24.6597;
  const wrapped = ((lmstHoursInput % solLengthHours) + solLengthHours) % solLengthHours;
  const hh = Math.floor(wrapped);
  const mm = Math.floor((wrapped - hh) * 60);
  const lmstFormatted = `Sol 142 · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} LMST`;

  // Peak warmth around 13:30 LMST (-20°C), minimum around dusk/pre-dawn (-85°C)
  // Cosine curve centered at 13.5h over 14-hour daytime/dusk cooling arc
  const deltaFromMidday = Math.abs(wrapped - 13.5);
  const normalizedArc = Math.min(1, deltaFromMidday / 7.5);
  const smoothCool = 0.5 - 0.5 * Math.cos(normalizedArc * Math.PI);

  // Midday = -20°C, Dusk = -85°C (+ slight sector bias clamped to [-85, -20])
  const rawTemp = -20 - smoothCool * 65 + sectorTempOffsetC * 0.12;
  const ambientTempC = Math.round(Math.max(-85, Math.min(-20, rawTemp)));

  const heaterActive = ambientTempC < COLD_THRESHOLD_C;
  const degreesBelow = heaterActive ? COLD_THRESHOLD_C - ambientTempC : 0; // 0..30
  const heaterWatts = heaterActive ? Math.round(28 + degreesBelow * 2.4) : 0;
  // Up to +48% extra PLSS battery drain at -85°C
  const batteryDrainMultiplier = heaterActive ? Number((1 + degreesBelow * 0.016).toFixed(3)) : 1;

  const phaseLabel: DiurnalThermalState['phaseLabel'] =
    wrapped >= 11 && wrapped < 15.5
      ? 'MIDDAY'
      : wrapped >= 15.5 && wrapped < 18
      ? 'AFTERNOON'
      : wrapped >= 18 && wrapped < 20.5
      ? 'DUSK'
      : 'NIGHTFALL';

  return {
    solNumber: 142,
    lmstHours: wrapped,
    lmstFormatted,
    phaseLabel,
    ambientTempC,
    heaterActive,
    heaterWatts,
    batteryDrainMultiplier,
  };
}

/**
 * Creates detailed NASA PIXL / SHERLOC / RIMFAX sample telemetry upon core extraction.
 */
export function buildCollectedSample(
  target: ScienceTarget,
  collectedAtLmst: string
): CollectedSample {
  if (target.kind === 'water_ice') {
    return {
      targetId: target.id,
      name: target.name,
      kind: target.kind,
      instrument: target.instrument,
      massKg: SAMPLE_MASS_KG,
      biosignatureReading: 'H₂O Cryo-Clathrate · 84% purity · Low Perchlorate (0.18 wt%)',
      mineralComposition: target.composition,
      collectedAtLmst,
    };
  }

  return {
    targetId: target.id,
    name: target.name,
    kind: target.kind,
    instrument: target.instrument,
    massKg: SAMPLE_MASS_KG,
    biosignatureReading: 'Raman Organic Carbon Peak (1605 cm⁻¹) · Aromatic Hydrocarbons',
    mineralComposition: target.composition,
    collectedAtLmst,
  };
}

/**
 * Computes metabolic and O₂ overhead from carried core sample payload mass (+2.5 kg/sample).
 */
export function computeSamplePayloadImpact(sampleCount: number) {
  const totalMassKg = Number((sampleCount * SAMPLE_MASS_KG).toFixed(1));
  // Each 2.5 kg core sample adds +22 kcal/h metabolic load & +3.8% O2 burn penalty on return
  const extraKcalHr = Math.round(totalMassKg * 8.8);
  const o2RateMultiplier = Number((1 + totalMassKg * 0.015).toFixed(3));
  return {
    totalMassKg,
    extraKcalHr,
    o2RateMultiplier,
  };
}

export interface RoverHazcamTelemetry {
  wheelSlipPct: number;
  pitchDeg: number;
  rollDeg: number;
  terrainElevationM: number;
}

/**
 * Computes directional Pitch°, Roll°, and Rocker-Bogie Wheel Slip % from live DEM elevation samples.
 */
export function computeRoverHazcamTelemetry(
  zone: LandingZone,
  roverPos: NormalizedCoord,
  headingRad: number,
  isMoving: boolean,
  hazard?: HazardAlertState | null
): RoverHazcamTelemetry {
  const cell = sampleCellAt(zone, roverPos, hazard);
  const centerElev = sampleElevationBilinear(zone, roverPos);

  const stepMeters = 60;
  const dxStep = (stepMeters / (zone.mapWidthKm * 1000)) * Math.cos(headingRad);
  const dyStep = (stepMeters / (zone.mapHeightKm * 1000)) * Math.sin(headingRad);

  const rxStep = (stepMeters / (zone.mapWidthKm * 1000)) * Math.cos(headingRad + Math.PI / 2);
  const ryStep = (stepMeters / (zone.mapHeightKm * 1000)) * Math.sin(headingRad + Math.PI / 2);

  const clamp01 = (v: number) => Math.max(0.01, Math.min(0.99, v));

  const aheadElev = sampleElevationBilinear(zone, {
    x: clamp01(roverPos.x + dxStep),
    y: clamp01(roverPos.y + dyStep),
  });
  const behindElev = sampleElevationBilinear(zone, {
    x: clamp01(roverPos.x - dxStep),
    y: clamp01(roverPos.y - dyStep),
  });
  const rightElev = sampleElevationBilinear(zone, {
    x: clamp01(roverPos.x + rxStep),
    y: clamp01(roverPos.y + ryStep),
  });
  const leftElev = sampleElevationBilinear(zone, {
    x: clamp01(roverPos.x - rxStep),
    y: clamp01(roverPos.y - ryStep),
  });

  const pitchDeg = Number(
    ((Math.atan2(aheadElev - behindElev, stepMeters * 2) * 180) / Math.PI).toFixed(1)
  );
  const rollDeg = Number(
    ((Math.atan2(rightElev - leftElev, stepMeters * 2) * 180) / Math.PI).toFixed(1)
  );

  // Rocker-Bogie wheel slip climbs on steep loose regolith & dust-laden slopes
  const baseSlip = isMoving ? 1.4 : 0.3;
  const slopeSlip = cell.slopeDeg * (isMoving ? 0.58 : 0.14);
  const dustSlip = cell.dustOpacityTau * (isMoving ? 1.25 : 0.2);
  const wheelSlipPct = Number(Math.min(34.0, baseSlip + slopeSlip + dustSlip).toFixed(1));

  return {
    wheelSlipPct,
    pitchDeg,
    rollDeg,
    terrainElevationM: Math.round(centerElev),
  };
}
