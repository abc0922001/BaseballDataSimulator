import React, { useMemo, useState } from 'react';
import { INITIAL_ELO } from '../engine/elo.ts';
import type { EloTrajectoryPoint } from '../engine/types.ts';

export interface EloChartProps {
  primaryTrajectory: EloTrajectoryPoint[];
  primaryLabel: string;
  seasons: number;
  estimatedElo?: number;
  secondaryTrajectory?: EloTrajectoryPoint[];
  secondaryLabel?: string;
}

const SVG_WIDTH = 720;
const SVG_HEIGHT = 230;
const PAD_LEFT = 48;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 28;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function buildXTicks(maxGame: number): number[] {
  if (maxGame <= 10) {
    return Array.from({ length: maxGame + 1 }, (_, i) => i);
  }
  if (maxGame === 162) {
    return [0, 27, 54, 81, 108, 135, 162];
  }
  if (maxGame === 1000) {
    return [0, 200, 400, 600, 800, 1000];
  }
  const steps = 5;
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i++) {
    ticks.push(Math.round((maxGame * i) / steps));
  }
  return ticks;
}

function findClosestTrajectoryPoint(
  trajectory: EloTrajectoryPoint[] | undefined,
  targetGame: number
): EloTrajectoryPoint | undefined {
  if (!trajectory || trajectory.length === 0) return undefined;
  let best = trajectory[0];
  let bestDiff = Math.abs(best.game - targetGame);
  for (let i = 1; i < trajectory.length; i++) {
    const pt = trajectory[i];
    const diff = Math.abs(pt.game - targetGame);
    if (diff < bestDiff) {
      best = pt;
      bestDiff = diff;
    } else if (pt.game > targetGame) {
      break;
    }
  }
  return best;
}

export const EloChart: React.FC<EloChartProps> = ({
  primaryTrajectory,
  primaryLabel,
  seasons,
  estimatedElo,
  secondaryTrajectory,
  secondaryLabel,
}) => {
  const [hoverGame, setHoverGame] = useState<number | null>(null);
  const isCompareMode = Boolean(secondaryTrajectory && secondaryTrajectory.length > 0);
  const maxGame = Math.max(
    1,
    primaryTrajectory[primaryTrajectory.length - 1]?.game ?? primaryTrajectory.length - 1
  );
  const xTicks = useMemo(() => buildXTicks(maxGame), [maxGame]);

  const bounds = useMemo(() => {
    let rawMin = 1460;
    let rawMax = 1540;

    for (const pt of primaryTrajectory) {
      if (isCompareMode) {
        if (pt.meanElo < rawMin) rawMin = pt.meanElo;
        if (pt.meanElo > rawMax) rawMax = pt.meanElo;
      } else if (seasons > 1) {
        const lo = Math.min(pt.minElo, pt.meanElo - pt.stdDevElo);
        const hi = Math.max(pt.maxElo, pt.meanElo + pt.stdDevElo);
        if (lo < rawMin) rawMin = lo;
        if (hi > rawMax) rawMax = hi;
      } else {
        if (pt.meanElo < rawMin) rawMin = pt.meanElo;
        if (pt.meanElo > rawMax) rawMax = pt.meanElo;
      }
    }

    if (!isCompareMode && estimatedElo !== undefined) {
      if (estimatedElo < rawMin) rawMin = estimatedElo;
      if (estimatedElo > rawMax) rawMax = estimatedElo;
    }

    if (secondaryTrajectory) {
      for (const pt of secondaryTrajectory) {
        if (pt.meanElo < rawMin) rawMin = pt.meanElo;
        if (pt.meanElo > rawMax) rawMax = pt.meanElo;
      }
    }

    const minY = Math.floor((rawMin - 8) / 10) * 10;
    const maxY = Math.ceil((rawMax + 8) / 10) * 10;
    const span = Math.max(40, maxY - minY);

    const step = span <= 100 ? 20 : span <= 200 ? 40 : 50;
    const yTicks: number[] = [];
    const firstTick = Math.ceil(minY / step) * step;
    for (let v = firstTick; v <= maxY; v += step) {
      yTicks.push(v);
    }
    if (!yTicks.includes(INITIAL_ELO)) {
      yTicks.push(INITIAL_ELO);
      yTicks.sort((a, b) => a - b);
    }

    return { minY, maxY, span, yTicks };
  }, [primaryTrajectory, secondaryTrajectory, seasons, isCompareMode, estimatedElo]);

  const toX = (game: number): number =>
    PAD_LEFT + (game / maxGame) * PLOT_WIDTH;

  const toY = (elo: number): number =>
    PAD_TOP + ((bounds.maxY - elo) / bounds.span) * PLOT_HEIGHT;

  const primaryPolyline = useMemo(
    () =>
      primaryTrajectory
        .map((pt) => `${toX(pt.game).toFixed(1)},${toY(pt.meanElo).toFixed(1)}`)
        .join(' '),
    [primaryTrajectory, bounds]
  );

  const secondaryPolyline = useMemo(() => {
    if (!secondaryTrajectory) return '';
    return secondaryTrajectory
      .map((pt) => `${toX(pt.game).toFixed(1)},${toY(pt.meanElo).toFixed(1)}`)
      .join(' ');
  }, [secondaryTrajectory, bounds]);

  const sdBandPolygon = useMemo(() => {
    if (isCompareMode || seasons <= 1 || primaryTrajectory.length === 0) return '';
    const upper = primaryTrajectory.map(
      (pt) => `${toX(pt.game).toFixed(1)},${toY(pt.meanElo + pt.stdDevElo).toFixed(1)}`
    );
    const lower = [...primaryTrajectory]
      .reverse()
      .map(
        (pt) => `${toX(pt.game).toFixed(1)},${toY(pt.meanElo - pt.stdDevElo).toFixed(1)}`
      );
    return [...upper, ...lower].join(' ');
  }, [primaryTrajectory, seasons, isCompareMode, bounds]);

  const minEnvelopePolyline = useMemo(() => {
    if (isCompareMode || seasons <= 1) return '';
    return primaryTrajectory
      .map((pt) => `${toX(pt.game).toFixed(1)},${toY(pt.minElo).toFixed(1)}`)
      .join(' ');
  }, [primaryTrajectory, seasons, isCompareMode, bounds]);

  const maxEnvelopePolyline = useMemo(() => {
    if (isCompareMode || seasons <= 1) return '';
    return primaryTrajectory
      .map((pt) => `${toX(pt.game).toFixed(1)},${toY(pt.maxElo).toFixed(1)}`)
      .join(' ');
  }, [primaryTrajectory, seasons, isCompareMode, bounds]);

  const singleSeasonExtrema = useMemo(() => {
    if (isCompareMode || seasons !== 1 || primaryTrajectory.length === 0) return null;
    let peak = primaryTrajectory[0];
    let valley = primaryTrajectory[0];
    for (const pt of primaryTrajectory) {
      if (pt.meanElo > peak.meanElo) peak = pt;
      if (pt.meanElo < valley.meanElo) valley = pt;
    }
    return { peak, valley };
  }, [primaryTrajectory, seasons, isCompareMode]);

  const activeGame = hoverGame ?? maxGame;
  const activePrimary = findClosestTrajectoryPoint(primaryTrajectory, activeGame);
  const activeSecondary = findClosestTrajectoryPoint(secondaryTrajectory, activeGame);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH;
    const ratio = (svgX - PAD_LEFT) / PLOT_WIDTH;
    const g = Math.round(Math.max(0, Math.min(1, ratio)) * maxGame);
    setHoverGame(g);
  };

  const baselineY = toY(INITIAL_ELO);

  return (
    <div className="space-y-2">
      {/* Header & Interactive Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-sans font-semibold">
            <span
              className={`w-3 h-0.5 inline-block rounded ${
                isCompareMode
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : 'bg-indigo-600 dark:bg-indigo-400'
              }`}
              aria-hidden="true"
            />
            {primaryLabel}
          </span>
          {isCompareMode && secondaryLabel && (
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-sans">
              <span
                className="w-3 h-0.5 inline-block rounded border-b border-dashed border-slate-500 dark:border-slate-400"
                aria-hidden="true"
              />
              {secondaryLabel}
            </span>
          )}
          {!isCompareMode && estimatedElo !== undefined && (
            <span className="inline-flex items-center gap-1.5 text-violet-600 dark:text-violet-400 font-sans font-semibold">
              <span
                className="w-3 h-0.5 inline-block border-b-2 border-dashed border-violet-500 dark:border-violet-400"
                aria-hidden="true"
              />
              配點預估 ({estimatedElo.toFixed(1)})
            </span>
          )}
          {!isCompareMode && seasons > 1 && (
            <span className="text-slate-500 dark:text-slate-400 font-sans">
              陰影：±1 SD · 虛線：極值包絡
            </span>
          )}
        </div>

        {activePrimary && (
          <div className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
            <span className="text-slate-500 dark:text-slate-400 mr-1.5">
              G{activePrimary.game}
              {hoverGame === null ? ' (季末)' : ''}:
            </span>
            {isCompareMode && activeSecondary ? (
              <>
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {activePrimary.meanElo.toFixed(1)}
                </strong>
                <span className="mx-1 text-slate-400">vs</span>
                <span>{activeSecondary.meanElo.toFixed(1)}</span>
                <span className="ml-1.5 text-slate-500 dark:text-slate-400">
                  (Δ{' '}
                  {activePrimary.meanElo - activeSecondary.meanElo >= 0 ? '+' : ''}
                  {(activePrimary.meanElo - activeSecondary.meanElo).toFixed(1)})
                </span>
              </>
            ) : (
              <>
                <strong className="text-indigo-600 dark:text-indigo-400">
                  {activePrimary.meanElo.toFixed(1)}
                </strong>
                {seasons > 1 && (
                  <span className="ml-1.5 text-slate-500 dark:text-slate-400">
                    (±{activePrimary.stdDevElo.toFixed(1)})
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Responsive SVG Chart */}
      <div className="bg-slate-50/70 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-2">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="w-full h-auto select-none touch-pan-y"
          role="img"
          aria-label={`${primaryLabel} ${maxGame} 場 Elo 走勢圖，G${maxGame} 數值為 ${
            primaryTrajectory[primaryTrajectory.length - 1]?.meanElo.toFixed(1) ?? '1500.0'
          }`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverGame(null)}
        >
          {/* Horizontal Gridlines & Y Labels */}
          {bounds.yTicks.map((tick) => {
            const y = toY(tick);
            const isBase = tick === INITIAL_ELO;
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={SVG_WIDTH - PAD_RIGHT}
                  y2={y}
                  className={
                    isBase
                      ? 'stroke-amber-500/70 dark:stroke-amber-400/60'
                      : 'stroke-slate-200 dark:stroke-slate-800'
                  }
                  strokeWidth={isBase ? 1.25 : 1}
                  strokeDasharray={isBase ? '4 4' : undefined}
                />
                <text
                  x={PAD_LEFT - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  className={`text-[10px] font-mono ${
                    isBase
                      ? 'fill-amber-600 dark:fill-amber-400 font-bold'
                      : 'fill-slate-400 dark:fill-slate-500'
                  }`}
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Vertical X Ticks */}
          {xTicks.map((tick) => {
            const x = toX(tick);
            return (
              <g key={tick}>
                <line
                  x1={x}
                  y1={PAD_TOP}
                  x2={x}
                  y2={SVG_HEIGHT - PAD_BOTTOM}
                  className="stroke-slate-200/70 dark:stroke-slate-800/70"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={SVG_HEIGHT - 8}
                  textAnchor="middle"
                  className="text-[10px] font-mono fill-slate-500 dark:fill-slate-400"
                >
                  G{tick}
                </text>
              </g>
            );
          })}

          {/* Baseline 1500 Label on Right */}
          <text
            x={SVG_WIDTH - PAD_RIGHT - 2}
            y={baselineY - 4}
            textAnchor="end"
            className="text-[9px] font-mono fill-amber-600/90 dark:fill-amber-400/90"
          >
            基準 1500
          </text>

          {/* Multi-season +/- 1 SD Band & Min/Max Envelope */}
          {sdBandPolygon && (
            <polygon
              points={sdBandPolygon}
              className="fill-indigo-500/15 dark:fill-indigo-400/15"
            />
          )}
          {minEnvelopePolyline && (
            <polyline
              fill="none"
              points={minEnvelopePolyline}
              className="stroke-indigo-400/40 dark:stroke-indigo-400/30"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}
          {maxEnvelopePolyline && (
            <polyline
              fill="none"
              points={maxEnvelopePolyline}
              className="stroke-indigo-400/40 dark:stroke-indigo-400/30"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          )}

          {/* Secondary Trajectory (Compare Mode: Baseline A) */}
          {secondaryPolyline && (
            <polyline
              fill="none"
              points={secondaryPolyline}
              className="stroke-slate-500 dark:stroke-slate-400"
              strokeWidth={1.75}
              strokeDasharray="5 3"
              strokeLinejoin="round"
            />
          )}

          {/* Estimated Elo Horizontal Reference Line */}
          {!isCompareMode && estimatedElo !== undefined && (
            <>
              <line
                x1={PAD_LEFT}
                y1={toY(estimatedElo)}
                x2={SVG_WIDTH - PAD_RIGHT}
                y2={toY(estimatedElo)}
                className="stroke-violet-500/85 dark:stroke-violet-400/80"
                strokeWidth={1.5}
                strokeDasharray="6 3"
              />
              <text
                x={SVG_WIDTH - PAD_RIGHT - 4}
                y={
                  toY(estimatedElo) - 5 < PAD_TOP + 9
                    ? toY(estimatedElo) + 12
                    : toY(estimatedElo) - 5
                }
                textAnchor="end"
                className="text-[9px] font-mono font-bold fill-violet-600 dark:fill-violet-400"
              >
                預估 {estimatedElo.toFixed(0)}
              </text>
            </>
          )}

          {/* Primary Trajectory */}
          {primaryPolyline && (
            <polyline
              fill="none"
              points={primaryPolyline}
              className={
                isCompareMode
                  ? 'stroke-emerald-600 dark:stroke-emerald-400'
                  : 'stroke-indigo-600 dark:stroke-indigo-400'
              }
              strokeWidth={2.25}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Single-Season Peak & Valley Markers */}
          {singleSeasonExtrema && (
            <>
              <circle
                cx={toX(singleSeasonExtrema.peak.game)}
                cy={toY(singleSeasonExtrema.peak.meanElo)}
                r={3.5}
                className="fill-emerald-500 stroke-white dark:stroke-slate-900"
                strokeWidth={1.5}
              />
              <text
                x={toX(singleSeasonExtrema.peak.game)}
                y={Math.max(PAD_TOP + 10, toY(singleSeasonExtrema.peak.meanElo) - 7)}
                textAnchor={
                  singleSeasonExtrema.peak.game > maxGame * 0.84
                    ? 'end'
                    : singleSeasonExtrema.peak.game < maxGame * 0.15
                    ? 'start'
                    : 'middle'
                }
                className="text-[9px] font-mono font-bold fill-emerald-600 dark:fill-emerald-400"
              >
                Peak {singleSeasonExtrema.peak.meanElo.toFixed(0)}
              </text>

              <circle
                cx={toX(singleSeasonExtrema.valley.game)}
                cy={toY(singleSeasonExtrema.valley.meanElo)}
                r={3.5}
                className="fill-rose-500 stroke-white dark:stroke-slate-900"
                strokeWidth={1.5}
              />
              <text
                x={toX(singleSeasonExtrema.valley.game)}
                y={Math.min(
                  SVG_HEIGHT - PAD_BOTTOM - 4,
                  toY(singleSeasonExtrema.valley.meanElo) + 12
                )}
                textAnchor={
                  singleSeasonExtrema.valley.game > maxGame * 0.84
                    ? 'end'
                    : singleSeasonExtrema.valley.game < maxGame * 0.15
                    ? 'start'
                    : 'middle'
                }
                className="text-[9px] font-mono font-bold fill-rose-600 dark:fill-rose-400"
              >
                Valley {singleSeasonExtrema.valley.meanElo.toFixed(0)}
              </text>
            </>
          )}

          {/* Interactive Hover Vertical Indicator */}
          {hoverGame !== null && activePrimary && (
            <g>
              <line
                x1={toX(activePrimary.game)}
                y1={PAD_TOP}
                x2={toX(activePrimary.game)}
                y2={SVG_HEIGHT - PAD_BOTTOM}
                className="stroke-slate-400/80 dark:stroke-slate-500/80"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <circle
                cx={toX(activePrimary.game)}
                cy={toY(activePrimary.meanElo)}
                r={4}
                className={
                  isCompareMode
                    ? 'fill-emerald-600 dark:fill-emerald-400 stroke-white dark:stroke-slate-900'
                    : 'fill-indigo-600 dark:fill-indigo-400 stroke-white dark:stroke-slate-900'
                }
                strokeWidth={1.5}
              />
              {isCompareMode && activeSecondary && (
                <circle
                  cx={toX(activeSecondary.game)}
                  cy={toY(activeSecondary.meanElo)}
                  r={3.5}
                  className="fill-slate-500 dark:fill-slate-400 stroke-white dark:stroke-slate-900"
                  strokeWidth={1.5}
                />
              )}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
