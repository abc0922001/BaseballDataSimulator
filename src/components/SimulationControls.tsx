import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Dices,
  Download,
  FileText,
  Hash,
  Loader2,
  Play,
  Timer,
} from 'lucide-react';

import type { ExportFeedbackState } from '../App.tsx';
import { H2H_GAME_OPTIONS } from '../engine/headToHeadMode.ts';
import type { CompetitionMode } from '../engine/types.ts';

interface SimulationControlsProps {
  competitionMode: CompetitionMode;
  rankedGamesPerSeason?: number;
  h2hGamesPerSeason?: number;
  seasons: number;
  seed: number;
  useRandomSeed: boolean;
  isRunning: boolean;
  progress: { completed: number; total: number };
  lastElapsedMs: number | null;
  canRunSimulation: boolean;
  hasResult: boolean;
  exportableCount?: number;
  exportFeedback?: ExportFeedbackState | null;
  onChangeSeasons: (seasons: number) => void;
  onChangeH2HGamesPerSeason?: (games: number) => void;
  onChangeSeed: (seed: number) => void;
  onToggleRandomSeed: (useRandom: boolean) => void;
  onRunSimulation: () => void;
  onSaveSnapshot: (snapshotName: string) => void;
  onCopyMarkdown?: () => void;
  onDownloadMarkdown?: () => void;
}

const SEASON_OPTIONS = [1, 10, 30, 50, 100] as const;

export const SimulationControls: React.FC<SimulationControlsProps> = ({
  competitionMode,
  rankedGamesPerSeason = 1000,
  h2hGamesPerSeason = 162,
  seasons,
  seed,
  useRandomSeed,
  isRunning,
  progress,
  lastElapsedMs,
  canRunSimulation,
  hasResult,
  exportableCount = 0,
  exportFeedback = null,
  onChangeSeasons,
  onChangeH2HGamesPerSeason,
  onChangeSeed,
  onToggleRandomSeed,
  onRunSimulation,
  onSaveSnapshot,
  onCopyMarkdown,
  onDownloadMarkdown,
}) => {
  const [snapshotName, setSnapshotName] = useState('');
  const [completionStatus, setCompletionStatus] = useState('');
  const wasRunningRef = useRef(false);

  useEffect(() => {
    if (wasRunningRef.current && !isRunning && hasResult) {
      setCompletionStatus(`已完成 ${seasons} 季蒙地卡羅模擬`);
    } else if (isRunning) {
      setCompletionStatus('');
    }
    wasRunningRef.current = isRunning;
  }, [isRunning, hasResult, seasons]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasResult) return;
    onSaveSnapshot(snapshotName.trim());
    setSnapshotName('');
  };

  const pct =
    progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        {/* Left: Season count & Seed config */}
        <div className="flex flex-wrap items-center gap-4">
          {/* Seasons selector */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">模擬規模：</span>
            {competitionMode === 'ranked100' ? (
              <span className="px-3 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                固定 {seasons} 季 × 主角隊 {rankedGamesPerSeason.toLocaleString()} 場/季 (Elo 相近天梯配對)
              </span>
            ) : competitionMode === 'headToHead' ? (
              <div className="flex flex-wrap items-center gap-2">
                {onChangeH2HGamesPerSeason && (
                  <div
                    role="group"
                    aria-label="單季對戰場數"
                    className="flex rounded-lg bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800"
                  >
                    {H2H_GAME_OPTIONS.map((gOpt) => (
                      <button
                        key={gOpt}
                        type="button"
                        disabled={isRunning}
                        onClick={() => onChangeH2HGamesPerSeason(gOpt)}
                        className={`px-2 py-1 rounded-md text-xs font-mono font-semibold transition cursor-pointer ${
                          h2hGamesPerSeason === gOpt
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {gOpt.toLocaleString()} 場
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex rounded-lg bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800">
                  {SEASON_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={isRunning}
                      onClick={() => onChangeSeasons(opt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold transition cursor-pointer ${
                        seasons === opt
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt} 季
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                  ({(seasons * h2hGamesPerSeason).toLocaleString()} 場對戰)
                </span>
              </div>
            ) : (
              <>
                <div className="flex rounded-lg bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800">
                  {SEASON_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={isRunning}
                      onClick={() => onChangeSeasons(opt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold transition cursor-pointer ${
                        seasons === opt
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {opt} 季
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                  ({(seasons * 2430).toLocaleString()} 場)
                </span>
              </>
            )}
          </div>

          {/* Seed configuration */}
          <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onToggleRandomSeed(!useRandomSeed)}
              className={`text-xs flex items-center gap-1 font-medium cursor-pointer ${
                useRandomSeed ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
              title="切換固定種子（可重現對照）或每次隨機種子"
            >
              {useRandomSeed ? (
                <>
                  <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                  隨機 Seed
                </>
              ) : (
                <>
                  <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                  固定 Seed
                </>
              )}
            </button>
            <input
              type="number"
              disabled={isRunning || useRandomSeed}
              value={seed}
              aria-label="隨機種子數值 (Seed)"
              onChange={(e) => onChangeSeed(Number(e.target.value) || 0)}
              className="w-20 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-2 py-0.5 text-xs font-mono text-slate-900 dark:text-slate-200 disabled:opacity-50"
            />
          </div>

          {/* Execute Button */}
          <button
            type="button"
            disabled={isRunning || !canRunSimulation}
            onClick={onRunSimulation}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-2 shadow-sm dark:shadow-md dark:shadow-blue-950/60 cursor-pointer"
          >
            {isRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Web Worker 運算中 ({progress.completed}/{progress.total} 季)...
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                {competitionMode === 'ranked100'
                  ? `啟動 ${seasons} 季排名賽模擬`
                  : competitionMode === 'headToHead'
                  ? `啟動 ${seasons} 季 1v1 對戰模擬`
                  : `啟動 ${seasons} 季蒙地卡羅模擬`}
              </>
            )}
          </button>

          {lastElapsedMs !== null && !isRunning && (
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1">
              <Timer className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
              耗時 {(lastElapsedMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>

        {/* Right: Save Snapshot Form */}
        <form onSubmit={handleSave} className="flex items-center gap-2">
          <input
            type="text"
            placeholder="輸入實驗快照名稱 (例如: 一棒長打 100)"
            aria-label="實驗快照名稱"
            value={snapshotName}
            onChange={(e) => setSnapshotName(e.target.value)}
            disabled={!hasResult || isRunning}
            className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-slate-200 w-60 focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!hasResult || isRunning}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
          >
            <BookmarkPlus className="w-4 h-4" aria-hidden="true" />
            儲存為實驗快照 (Snapshot)
          </button>
        </form>
      </div>

      <p role="status" className="visually-hidden">
        {completionStatus}
        {exportFeedback ? ` ${exportFeedback.message}` : ''}
      </p>

      {/* One-click Markdown Export Bar for AI Analysis */}
      {(onCopyMarkdown || onDownloadMarkdown) && (
        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <FileText className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
            <span>一鍵匯出全部模擬成績與快照（Markdown，適合貼給 AI 分析）</span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300">
              共 {exportableCount} 組
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {exportFeedback && (
              <span
                className={`text-xs font-medium px-2.5 py-1 rounded-md ${
                  exportFeedback.type === 'error'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {exportFeedback.message}
              </span>
            )}
            {onCopyMarkdown && (
              <button
                type="button"
                disabled={isRunning || exportableCount === 0}
                onClick={onCopyMarkdown}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
              >
                {exportFeedback?.type === 'copied' ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                複製全部成績 (MD)
              </button>
            )}
            {onDownloadMarkdown && (
              <button
                type="button"
                disabled={isRunning || exportableCount === 0}
                onClick={onDownloadMarkdown}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                下載 .md
              </button>
            )}
          </div>
        </div>
      )}

      {/* Live Progress Bar when running */}
      {isRunning && (
        <div className="mt-3">
          <div className="flex justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1">
            <span>
              正在平行模擬第 {progress.completed} / {progress.total} 季 (
              {(
                progress.completed *
                (competitionMode === 'ranked100'
                  ? rankedGamesPerSeason
                  : competitionMode === 'headToHead'
                  ? h2hGamesPerSeason
                  : 2430)
              ).toLocaleString()}{' '}
              {competitionMode === 'ranked100'
                ? '場主角隊比賽已完成'
                : competitionMode === 'headToHead'
                ? '場 1v1 比賽已完成'
                : '場已完成'})
            </span>
            <span>{pct}%</span>
          </div>
          <progress
            className="bds-progress w-full h-2 block"
            value={progress.completed}
            max={progress.total}
            aria-label="蒙地卡羅模擬進度"
          />
        </div>
      )}
    </div>
  );
};
