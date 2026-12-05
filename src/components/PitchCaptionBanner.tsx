import React from 'react';
import { Film, Square } from 'lucide-react';

export interface PitchPhaseMeta {
  index: 1 | 2 | 3 | 4 | 5;
  tag: string;
  caption: string;
}

export const PITCH_DURATION_MS = 35_000;

export function getPitchPhaseMeta(elapsedMs: number): PitchPhaseMeta {
  if (elapsedMs < 6000) {
    return {
      index: 1,
      tag: '01/05 · JEZERO ROVER TELEOP',
      caption:
        "On Mars, a 14-min radio delay means Earth can't save astronauts. Autonomous AI & Rovers have to.",
    };
  }
  if (elapsedMs < 13000) {
    return {
      index: 2,
      tag: '02/05 · MOBILE UHF RELAY',
      caption:
        'Real-time A* pathfinding + 6-Wheel Scout Rover acting as a Mobile UHF Radio Relay.',
    };
  }
  if (elapsedMs < 21000) {
    return {
      index: 3,
      tag: '03/05 · xEMU PHYSICS & BUDDY SYNC',
      caption:
        'xEMU Suit Physics: Live O₂, Sol thermal drain (-85°C), Dual-Crew Buddy Sync & Core Sample Mass.',
    };
  }
  if (elapsedMs < 29000) {
    return {
      index: 4,
      tag: '04/05 · X2.4 SOLAR STORM RE-ROUTE',
      caption:
        'X2.4 Solar Storm Hit! ARES-AI autonomously re-routes the crew to a lava-tube shelter.',
    };
  }
  return {
    index: 5,
    tag: '05/05 · TELEMETRY & FLIGHT PLAN',
    caption:
      'AresNav v2.0 — Built with real NASA MRO, DONKI & Perseverance telemetry.',
  };
}

export function formatMmSs(ms: number): string {
  const totalSec = Math.max(0, Math.min(35, Math.floor(ms / 1000)));
  const sec = String(totalSec).padStart(2, '0');
  return `00:${sec}`;
}

interface PitchCaptionBannerProps {
  active: boolean;
  isRecording: boolean;
  elapsedMs: number;
  onStop: () => void;
}

export const PitchCaptionBanner: React.FC<PitchCaptionBannerProps> = ({
  active,
  isRecording,
  elapsedMs,
  onStop,
}) => {
  if (!active) return null;

  const phase = getPitchPhaseMeta(elapsedMs);
  const progressPct = Math.min(100, (elapsedMs / PITCH_DURATION_MS) * 100);
  const remainingSec = Math.max(0, (PITCH_DURATION_MS - elapsedMs) / 1000);

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="NASA Pitch Showcase Subtitle Banner"
      className="no-print fixed bottom-3 left-1/2 -translate-x-1/2 z-[75] w-[min(94vw,760px)] rounded-xl bg-[#040812]/94 backdrop-blur-md border border-sky-400/55 shadow-[0_16px_48px_rgba(0,0,0,0.92),0_0_28px_rgba(56,189,248,0.28)] px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {isRecording ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-rose-600/25 border border-rose-400/70 font-mono tabular-nums text-[10px] font-bold text-rose-200 tracking-wider">
              <span className="inline-block w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
              REC {formatMmSs(elapsedMs)} / 00:35
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 font-mono tabular-nums text-[10px] font-bold text-sky-200 tracking-wider">
              <Film className="w-3 h-3 text-sky-300" />
              PITCH PREVIEW · {formatMmSs(elapsedMs)} / 00:35
            </span>
          )}

          <span className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-400/40 font-mono text-[10px] font-bold text-orange-300 tracking-wider">
            {phase.tag}
          </span>

          <span className="font-mono tabular-nums text-[11px] text-slate-300">
            -{remainingSec.toFixed(1)}s
          </span>
        </div>

        <button
          type="button"
          onClick={onStop}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-600/90 hover:bg-rose-500 border border-rose-300/60 text-white font-display text-[11px] font-bold tracking-wide transition-all cursor-pointer whitespace-nowrap"
        >
          <Square className="w-2.5 h-2.5 fill-current shrink-0" />
          <span>{isRecording ? 'Stop & Save' : 'Stop Preview'}</span>
        </button>
      </div>

      <p className="text-sm sm:text-[15px] font-medium text-white tracking-[0.01em] leading-snug drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
        {phase.caption}
      </p>

      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800/95 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-orange-400 transition-[width] duration-100"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
};
