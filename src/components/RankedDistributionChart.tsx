import React, { useMemo, useState } from 'react';
import { INITIAL_ELO } from '../engine/elo.ts';
import type { RankedDistributionBin } from '../engine/types.ts';

interface RankedDistributionChartProps {
  bins: RankedDistributionBin[];
  eloMin: number;
  eloMax: number;
  userElo: number;
  userEstimatedElo?: number;
  userEloRank: number;
  totalTeams: number;
  opponentMean: number;
  opponentStdDev: number;
  opponentMin: number;
  opponentMax: number;
}

const SVG_WIDTH = 560;
const SVG_HEIGHT = 230;
const PAD_LEFT = 38;
const PAD_RIGHT = 16;
const PAD_TOP = 26;
const PAD_BOTTOM = 30;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

export const RankedDistributionChart: React.FC<RankedDistributionChartProps> = ({
  bins,
  eloMin,
  eloMax,
  userElo,
  userEstimatedElo,
  userEloRank,
  totalTeams,
  opponentMean,
  opponentStdDev,
  opponentMin,
  opponentMax,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxCount = useMemo(
    () => Math.max(4, ...bins.map((b) => b.count)),
    [bins]
  );

  const yStep = maxCount <= 10 ? 2 : maxCount <= 20 ? 5 : 10;
  const yMax = Math.ceil(maxCount / yStep) * yStep;
  const yTicks = useMemo(() => {
    const arr: number[] = [];
    for (let v = 0; v <= yMax; v += yStep) {
      arr.push(v);
    }
    return arr;
  }, [yMax, yStep]);

  const span = Math.max(100, eloMax - eloMin);
  const toX = (elo: number): number =>
    PAD_LEFT + ((elo - eloMin) / span) * PLOT_WIDTH;
  const toY = (count: number): number =>
    PAD_TOP + (1 - count / Math.max(1, yMax)) * PLOT_HEIGHT;

  const clampedUserElo = Math.max(eloMin, Math.min(eloMax, userElo));
  const userX = toX(clampedUserElo);
  const clampedEstElo =
    userEstimatedElo !== undefined
      ? Math.max(eloMin, Math.min(eloMax, userEstimatedElo))
      : null;
  const estX = clampedEstElo !== null ? toX(clampedEstElo) : null;
  const estNearUser = estX !== null && Math.abs(estX - userX) < 58;
  const baseX = toX(INITIAL_ELO);
  const activeBin = hoverIdx !== null ? bins[hoverIdx] : null;
  const topPct = ((userEloRank / Math.max(1, totalTeams)) * 100).toFixed(1);

  return (
    <div className="space-y-2">
      {/* Header & Hover Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-3 font-sans">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500/80 dark:bg-indigo-400/80 inline-block" aria-hidden="true" />
            99 支對手隱藏 Elo 分佈
          </span>
          <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-semibold">
            <span className="w-0.5 h-3 bg-blue-600 dark:bg-blue-400 inline-block" aria-hidden="true" />
            主角實際 ({userElo.toFixed(1)})
          </span>
          {userEstimatedElo !== undefined && (
            <span className="inline-flex items-center gap-1.5 text-violet-600 dark:text-violet-400 font-semibold">
              <span
                className="w-0.5 h-3 border-l-2 border-dashed border-violet-500 dark:border-violet-400 inline-block"
                aria-hidden="true"
              />
              配點預估 ({userEstimatedElo.toFixed(1)})
            </span>
          )}
        </div>

        <div className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
          {activeBin ? (
            <>
              <span className="text-slate-500 dark:text-slate-400 mr-1">
                [{activeBin.minElo}–{activeBin.maxElo}]:
              </span>
              <strong className="text-indigo-600 dark:text-indigo-400">
                {activeBin.count} 隊
              </strong>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400 mr-1">主角落點:</span>
              <strong className="text-blue-600 dark:text-blue-400">
                #{userEloRank} / {totalTeams} (Top {topPct}%)
              </strong>
            </>
          )}
        </div>
      </div>

      {/* SVG Histogram */}
      <div className="bg-slate-50/70 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-lg p-2">
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label={`99 支對手隱藏 Elo 常態分佈直方圖，範圍 ${eloMin} 至 ${eloMax}，主角季末顯示 Elo 為 ${userElo.toFixed(1)}，排名第 ${userEloRank} 名`}
          onPointerLeave={() => setHoverIdx(null)}
        >
          {/* Y Gridlines */}
          {yTicks.map((tick) => {
            const y = toY(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={SVG_WIDTH - PAD_RIGHT}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  className="text-[10px] font-mono fill-slate-400 dark:fill-slate-500"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Histogram Bars */}
          {bins.map((bin, idx) => {
            const x0 = toX(bin.minElo);
            const x1 = toX(bin.maxElo);
            const barW = Math.max(2, x1 - x0 - 2);
            const barY = toY(bin.count);
            const barH = Math.max(0, SVG_HEIGHT - PAD_BOTTOM - barY);
            const isHovered = hoverIdx === idx;
            const containsUser =
              clampedUserElo >= bin.minElo &&
              (clampedUserElo < bin.maxElo || (idx === bins.length - 1 && clampedUserElo <= bin.maxElo));

            return (
              <g
                key={bin.minElo}
                onPointerEnter={() => setHoverIdx(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={x0 + 1}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx={2}
                  className={
                    isHovered
                      ? 'fill-indigo-600 dark:fill-indigo-400 transition-colors'
                      : containsUser
                      ? 'fill-blue-500/45 dark:fill-blue-400/40 stroke-blue-500/70'
                      : 'fill-indigo-500/60 dark:fill-indigo-400/50 transition-colors'
                  }
                  strokeWidth={containsUser ? 1 : 0}
                />
                {bin.count > 0 && (
                  <text
                    x={x0 + 1 + barW / 2}
                    y={barY - 4}
                    textAnchor="middle"
                    className="text-[9px] font-mono fill-slate-500 dark:fill-slate-400"
                  >
                    {bin.count}
                  </text>
                )}
              </g>
            );
          })}

          {/* Baseline 1500 Reference Line */}
          <line
            x1={baseX}
            y1={PAD_TOP}
            x2={baseX}
            y2={SVG_HEIGHT - PAD_BOTTOM}
            className="stroke-amber-500/80 dark:stroke-amber-400/75"
            strokeWidth={1.25}
            strokeDasharray="4 3"
          />
          <text
            x={baseX - 4}
            y={PAD_TOP - 8}
            textAnchor="end"
            className="text-[9px] font-mono font-bold fill-amber-600 dark:fill-amber-400"
          >
            開季基準 1500
          </text>

          {/* Estimated Elo Vertical Reference Line */}
          {estX !== null && userEstimatedElo !== undefined && (
            <>
              <line
                x1={estX}
                y1={PAD_TOP + 2}
                x2={estX}
                y2={SVG_HEIGHT - PAD_BOTTOM}
                className="stroke-violet-500/85 dark:stroke-violet-400/85"
                strokeWidth={1.75}
                strokeDasharray="4 3"
              />
              <text
                x={
                  estNearUser
                    ? estX <= userX
                      ? estX - 5
                      : estX + 5
                    : estX >= eloMax - 55
                    ? estX - 5
                    : estX + 5
                }
                y={estNearUser ? PAD_TOP + 12 : PAD_TOP - 8}
                textAnchor={
                  estNearUser
                    ? estX <= userX
                      ? 'end'
                      : 'start'
                    : estX >= eloMax - 55
                    ? 'end'
                    : 'start'
                }
                className="text-[9px] font-mono font-bold fill-violet-600 dark:fill-violet-300"
              >
                預估 {userEstimatedElo.toFixed(0)}
                {userEstimatedElo > eloMax ? ' >' : userEstimatedElo < eloMin ? ' <' : ''}
              </text>
            </>
          )}

          {/* User Team Display Elo Vertical Line */}
          <line
            x1={userX}
            y1={PAD_TOP + 2}
            x2={userX}
            y2={SVG_HEIGHT - PAD_BOTTOM}
            className="stroke-blue-600 dark:stroke-sky-400"
            strokeWidth={2}
          />
          <circle
            cx={userX}
            cy={PAD_TOP + 4}
            r={3.5}
            className="fill-blue-600 dark:fill-sky-400 stroke-white dark:stroke-slate-900"
            strokeWidth={1.5}
          />
          <text
            x={clampedUserElo >= INITIAL_ELO ? userX + 6 : userX - 6}
            y={PAD_TOP - 8}
            textAnchor={clampedUserElo >= INITIAL_ELO ? 'start' : 'end'}
            className="text-[9px] font-mono font-bold fill-blue-700 dark:fill-sky-300"
          >
            主角 {userElo.toFixed(0)}
          </text>

          {/* X Axis Ticks */}
          {[1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900].map((tick) => {
            if (tick < eloMin || tick > eloMax) return null;
            const x = toX(tick);
            return (
              <text
                key={tick}
                x={x}
                y={SVG_HEIGHT - 9}
                textAnchor="middle"
                className="text-[10px] font-mono fill-slate-500 dark:fill-slate-400"
              >
                {tick}
              </text>
            );
          })}
        </svg>
      </div>

      {/* Distribution Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
        <span>
          99 對手隱藏 Elo 均值 <strong className="text-slate-800 dark:text-slate-200">{opponentMean.toFixed(1)}</strong> ·
          SD <strong className="text-slate-800 dark:text-slate-200">{opponentStdDev.toFixed(1)}</strong>
        </span>
        <span>
          範圍 <strong className="text-slate-800 dark:text-slate-200">[{opponentMin.toFixed(0)}, {opponentMax.toFixed(0)}]</strong>
        </span>
      </div>
    </div>
  );
};
