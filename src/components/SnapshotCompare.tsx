import React, { useId, useState } from 'react';
import { Check, Copy, Download, GitCompare, Trash2, Upload } from 'lucide-react';
import type { ExportFeedbackState } from '../App.tsx';
import { formatGameRulesShortLabel } from '../engine/gameRules.ts';
import { getRankedScaleFactor } from '../engine/rankedMode.ts';
import type { ExperimentSnapshot, RankedStatScale } from '../engine/types.ts';
import { EloChart } from './EloChart.tsx';

interface SnapshotCompareProps {
  snapshots: ExperimentSnapshot[];
  statScale?: RankedStatScale;
  exportableCount?: number;
  exportFeedback?: ExportFeedbackState | null;
  onRestoreSnapshot: (snapshot: ExperimentSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onCopyMarkdown?: () => void;
  onDownloadMarkdown?: () => void;
}

export const SnapshotCompare: React.FC<SnapshotCompareProps> = ({
  snapshots,
  statScale = 'raw1000',
  exportableCount = snapshots.length,
  exportFeedback = null,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onCopyMarkdown,
  onDownloadMarkdown,
}) => {
  const [selectedAId, setSelectedAId] = useState<string>('');
  const [selectedBId, setSelectedBId] = useState<string>('');
  const selectAId = useId();
  const selectBId = useId();

  if (snapshots.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center shadow-xs dark:shadow-lg transition-colors">
        <GitCompare className="w-8 h-8 text-slate-400 dark:text-slate-600 mx-auto mb-2" aria-hidden="true" />
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-300">
          尚無已儲存的實驗快照 (No Saved Snapshots)
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          在上方執行模擬後點擊「儲存為實驗快照」，即可在此並排比較「全 50 基準」、「一棒長打 100」、「四棒長打 100」等實驗的勝率差 ΔWin%、得分差 ΔR/G 與各棒次 WPA / RE24 消長。
        </p>
      </div>
    );
  }

  const snapA =
    snapshots.find((s) => s.id === selectedAId) ?? snapshots[0];
  const snapB =
    snapshots.find((s) => s.id === selectedBId) ??
    snapshots[snapshots.length > 1 ? snapshots.length - 1 : 0];

  const uA = snapA.result.userTeamSummary;
  const uB = snapB.result.userTeamSummary;
  const compModeA = snapA.competitionMode ?? snapA.result.competitionMode ?? 'mlb30';
  const compModeB = snapB.competitionMode ?? snapB.result.competitionMode ?? 'mlb30';
  const bothRanked = compModeA === 'ranked100' && compModeB === 'ranked100';
  const rankedA = snapA.result.rankedSummary?.userTeam;
  const rankedB = snapB.result.rankedSummary?.userTeam;
  const sameTrajectorySpan =
    (snapA.result.userEloTrajectory[snapA.result.userEloTrajectory.length - 1]?.game ?? 0) ===
    (snapB.result.userEloTrajectory[snapB.result.userEloTrajectory.length - 1]?.game ?? 0);

  const formatDelta = (val: number, decimals = 2, suffix = '') => {
    const sign = val > 0 ? '+' : '';
    return `${sign}${val.toFixed(decimals)}${suffix}`;
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg space-y-5 transition-colors">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <GitCompare className="w-5 h-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              A/B 實驗快照並排對照實驗室 (Snapshot Comparison & Lineup Diff)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              直接對比不同打線配置或棒次排列在多季模擬下的期望勝場、得分效率與各棒次 WPA / RE24 差異
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            已儲存 {snapshots.length} 組實驗快照
          </span>
          {exportFeedback && (
            <span
              className={`text-[11px] font-medium px-2 py-0.5 rounded ${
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
              disabled={exportableCount === 0}
              onClick={onCopyMarkdown}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shadow-xs transition"
            >
              {exportFeedback?.type === 'copied' ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              複製全部 (MD)
            </button>
          )}
          {onDownloadMarkdown && (
            <button
              type="button"
              disabled={exportableCount === 0}
              onClick={onDownloadMarkdown}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shadow-xs transition"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              下載 .md
            </button>
          )}
        </div>
      </div>

      {/* All Snapshots Summary Table */}
      <div
        tabIndex={0}
        role="region"
        aria-label="已儲存實驗快照總覽表"
        className="overflow-x-auto"
      >
        <table className="w-full text-left border-collapse text-xs font-mono">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <th scope="col" className="py-2 px-2">快照名稱</th>
              <th scope="col" className="py-2 px-2">模式 / 點數</th>
              <th scope="col" className="py-2 px-2 text-right">季數 (Seed)</th>
              <th scope="col" className="py-2 px-2 text-right">平均勝場 (Avg W)</th>
              <th scope="col" className="py-2 px-2 text-right">實際勝率 (Win%)</th>
              <th scope="col" className="py-2 px-2 text-right">畢氏勝率 (Pyth%)</th>
              <th scope="col" className="py-2 px-2 text-right">季末 Elo (ΔElo)</th>
              <th scope="col" className="py-2 px-2 text-right">場均得分 (R/G)</th>
              <th scope="col" className="py-2 px-2 text-right">封王率%</th>
              <th scope="col" className="py-2 px-2 text-right">總晉級率%</th>
              <th scope="col" className="py-2 px-2 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {snapshots.map((s) => {
              const u = s.result.userTeamSummary;
              const sCompMode = s.competitionMode ?? s.result.competitionMode ?? 'mlb30';
              const isRankedSnap = sCompMode === 'ranked100';
              const isH2HSnap = sCompMode === 'headToHead';
              const sGames = s.gamesPerSeason ?? s.result.gamesPerSeason ?? (isRankedSnap ? 1000 : 162);
              const sScale = isRankedSnap ? getRankedScaleFactor(statScale, sGames) : 1;
              const sRankedRank = s.result.rankedSummary?.userTeam.eloRank;
              const sH2H = s.result.headToHeadSummary;
              return (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <th scope="row" className="py-2 px-2 font-sans text-left font-semibold text-slate-900 dark:text-white">
                    <div>{s.name}</div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      {isRankedSnap
                        ? `100隊排名賽 · Elo #${sRankedRank ?? '-'} / 100`
                        : isH2HSnap && sH2H
                        ? `兩隊 1v1 對戰 (${sGames}場) · BO7 ${sH2H.teamA.bestOfSevenWinPct.toFixed(1)}%`
                        : '30隊 MLB 聯盟賽'}
                    </div>
                  </th>
                  <td className="py-2 px-2 font-sans text-slate-600 dark:text-slate-300">
                    <div>
                      {s.mode === 'budget' ? '1800點預算' : '自由變因'} (
                      {isH2HSnap && s.opponentTotalBudgetUsed !== undefined
                        ? `A:${s.totalBudgetUsed} / B:${s.opponentTotalBudgetUsed}`
                        : `${s.totalBudgetUsed}點`}
                      )
                    </div>
                    <div
                      className={`text-[10px] font-semibold mt-0.5 ${
                        (s.gameRules?.mode ?? s.result.gameRules?.mode) === 'mlbProGame'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {formatGameRulesShortLabel(s.gameRules ?? s.result.gameRules)}
                    </div>
                  </td>
                  <td className="py-2 px-2 text-right text-slate-500 dark:text-slate-400">
                    {s.seasons}季 (#{s.seed})
                  </td>
                  <td className="py-2 px-2 text-right font-bold text-slate-900 dark:text-white">
                    {(u.avgW * sScale).toFixed(1)}W
                    {isRankedSnap && (
                      <div className="text-[10px] font-normal text-slate-400">
                        {statScale === 'per162' ? '換算162場' : `${sGames}場`}
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right text-blue-600 dark:text-blue-400">
                    {u.avgWinPct.toFixed(4)}
                  </td>
                  <td className="py-2 px-2 text-right text-sky-600 dark:text-sky-400">
                    {u.avgPythWinPct.toFixed(4)}
                  </td>
                  <td className="py-2 px-2 text-right text-indigo-600 dark:text-indigo-400 font-semibold">
                    <div>
                      {u.avgElo.toFixed(1)} ({formatDelta(u.deltaElo, 1)})
                    </div>
                    {s.result.userEstimatedElo !== undefined && (
                      <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        預估 {s.result.userEstimatedElo.toFixed(0)} (實測{' '}
                        {formatDelta(u.avgElo - s.result.userEstimatedElo, 1)})
                      </div>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400">
                    {u.avgRunsPerGame.toFixed(2)}
                  </td>
                  <td className="py-2 px-2 text-right text-amber-600 dark:text-amber-400">
                    {u.divisionTitlePct.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right text-emerald-600 dark:text-emerald-400 font-semibold">
                    {u.postseasonBerthPct.toFixed(1)}%
                  </td>
                  <td className="py-2 px-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(s)}
                        title={`載入快照：${s.name}`}
                        aria-label={`套用快照：${s.name}`}
                        className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-sans text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="w-3 h-3" aria-hidden="true" />
                        套用
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(s.id)}
                        title={`刪除快照：${s.name}`}
                        aria-label={`刪除快照：${s.name}`}
                        className="p-1.5 rounded bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/60 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* A vs B Selector & Head-to-Head Delta Comparison */}
      <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor={selectAId} className="text-xs font-bold text-slate-600 dark:text-slate-400">
                基準組 A (Baseline)：
              </label>
              <select
                id={selectAId}
                value={snapA.id}
                onChange={(e) => setSelectedAId(e.target.value)}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1 text-xs text-slate-900 dark:text-white"
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.result.userTeamSummary.avgW.toFixed(1)}W)
                  </option>
                ))}
              </select>
            </div>

            <span className="text-xs font-bold text-slate-400 dark:text-slate-500">VS.</span>

            <div className="flex items-center gap-2">
              <label htmlFor={selectBId} className="text-xs font-bold text-blue-600 dark:text-blue-400">
                實驗組 B (Experiment)：
              </label>
              <select
                id={selectBId}
                value={snapB.id}
                onChange={(e) => setSelectedBId(e.target.value)}
                className="bg-white dark:bg-slate-900 border border-blue-400 dark:border-blue-600/60 rounded px-2.5 py-1 text-xs text-slate-900 dark:text-white"
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.result.userTeamSummary.avgW.toFixed(1)}W)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Key Team Deltas (B - A) */}
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono">
            <div>
              勝場差 ΔW：
              <strong
                className={
                  uB.avgW - uA.avgW >= 0 ? 'text-emerald-600 dark:text-emerald-400 ml-1' : 'text-rose-600 dark:text-rose-400 ml-1'
                }
              >
                {formatDelta(uB.avgW - uA.avgW, 2, ' 場')}
              </strong>
            </div>
            <div>
              勝率差 ΔWin%：
              <strong
                className={
                  uB.avgWinPct - uA.avgWinPct >= 0
                    ? 'text-emerald-600 dark:text-emerald-400 ml-1'
                    : 'text-rose-600 dark:text-rose-400 ml-1'
                }
              >
                {formatDelta((uB.avgWinPct - uA.avgWinPct) * 100, 2, '%')}
              </strong>
            </div>
            <div>
              場均得分差 ΔR/G：
              <strong
                className={
                  uB.avgRunsPerGame - uA.avgRunsPerGame >= 0
                    ? 'text-emerald-600 dark:text-emerald-400 ml-1'
                    : 'text-rose-600 dark:text-rose-400 ml-1'
                }
              >
                {formatDelta(uB.avgRunsPerGame - uA.avgRunsPerGame, 2, ' 分')}
              </strong>
            </div>
            <div>
              封王率差 ΔDiv%：
              <strong
                className={
                  uB.divisionTitlePct - uA.divisionTitlePct >= 0
                    ? 'text-amber-600 dark:text-amber-400 ml-1'
                    : 'text-rose-600 dark:text-rose-400 ml-1'
                }
              >
                {formatDelta(uB.divisionTitlePct - uA.divisionTitlePct, 1, '%')}
              </strong>
            </div>
            <div>
              Elo 差 ΔElo：
              <strong
                className={
                  uB.avgElo - uA.avgElo >= 0
                    ? 'text-indigo-600 dark:text-indigo-400 ml-1'
                    : 'text-rose-600 dark:text-rose-400 ml-1'
                }
              >
                {formatDelta(uB.avgElo - uA.avgElo, 1)}
              </strong>
            </div>
            {bothRanked && rankedA && rankedB && (
              <div>
                名次差 ΔRank：
                <strong
                  className={
                    rankedA.eloRank - rankedB.eloRank >= 0
                      ? 'text-emerald-600 dark:text-emerald-400 ml-1'
                      : 'text-rose-600 dark:text-rose-400 ml-1'
                  }
                >
                  {rankedA.eloRank - rankedB.eloRank >= 0 ? '前進 +' : '退步 '}
                  {rankedA.eloRank - rankedB.eloRank} 名 (#{rankedA.eloRank} → #{rankedB.eloRank})
                </strong>
              </div>
            )}
          </div>
        </div>

        {/* Cross Competition Mode Notice */}
        {compModeA !== compModeB && (
          <div className="text-[11px] px-3 py-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-indigo-800 dark:text-indigo-300 flex flex-wrap items-center gap-2">
            <span className="font-bold">跨賽制對照：</span>
            <span>
              A 組為「
              {compModeA === 'ranked100'
                ? '100 隊排名賽'
                : compModeA === 'headToHead'
                ? '兩隊 1v1 對戰'
                : '30 隊 MLB 聯盟賽'}
              」
            </span>
            <span>vs.</span>
            <span>
              B 組為「
              {compModeB === 'ranked100'
                ? '100 隊排名賽'
                : compModeB === 'headToHead'
                ? '兩隊 1v1 對戰'
                : '30 隊 MLB 聯盟賽'}
              」（因單季場數不同，Elo 軌跡疊圖暫隱藏）
            </span>
          </div>
        )}

        {/* Ruleset Diff Notice when A and B use different rules */}
        {formatGameRulesShortLabel(snapA.gameRules ?? snapA.result.gameRules) !==
          formatGameRulesShortLabel(snapB.gameRules ?? snapB.result.gameRules) && (
          <div className="text-[11px] px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-wrap items-center gap-2">
            <span className="font-bold">跨規則對照：</span>
            <span>A 組為「{formatGameRulesShortLabel(snapA.gameRules ?? snapA.result.gameRules)}」</span>
            <span>vs.</span>
            <span>B 組為「{formatGameRulesShortLabel(snapB.gameRules ?? snapB.result.gameRules)}」</span>
          </div>
        )}

        {/* A vs B Elo Trajectory Comparison */}
        {sameTrajectorySpan && snapA.result.userEloTrajectory && snapB.result.userEloTrajectory && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <EloChart
              primaryTrajectory={snapB.result.userEloTrajectory}
              primaryLabel={`實驗組 B：${snapB.name}`}
              secondaryTrajectory={snapA.result.userEloTrajectory}
              secondaryLabel={`基準組 A：${snapA.name}`}
              seasons={snapB.seasons}
            />
          </div>
        )}

        {/* 1~9 Slot-by-Slot Comparison Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="1 至 9 棒快照數據對比表"
          className="overflow-x-auto"
        >
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 uppercase">
                <th scope="col" className="py-1.5 px-2">棒次</th>
                <th scope="col" className="py-1.5 px-2">A 組打者 (C/P/S/E)</th>
                <th scope="col" className="py-1.5 px-2">B 組打者 (C/P/S/E)</th>
                <th scope="col" className="py-1.5 px-2 text-right">PA (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">HR (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">RBI (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">OPS+ (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">wRC+ (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">WAR (A→B)</th>
                <th scope="col" className="py-1.5 px-2 text-right">RE24 (B - A)</th>
                <th scope="col" className="py-1.5 px-2 text-right">WPA (B - A)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
              {snapA.result.userBatters.map((bA, idx) => {
                const bB = snapB.result.userBatters[idx];
                const dWAR = bB.war - bA.war;
                const dRE24 = bB.re24 - bA.re24;
                const dWPA = bB.wpa - bA.wpa;
                const attrChanged =
                  bA.attributes.contact !== bB.attributes.contact ||
                  bA.attributes.power !== bB.attributes.power ||
                  bA.attributes.speed !== bB.attributes.speed ||
                  bA.attributes.eye !== bB.attributes.eye;

                return (
                  <tr
                    key={bA.slot}
                    className={attrChanged ? 'bg-blue-50/80 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'}
                  >
                    <th scope="row" className="py-1.5 px-2 text-left font-bold text-blue-600 dark:text-blue-400">
                      #{bA.slot}
                    </th>
                    <td className="py-1.5 px-2 font-sans text-slate-700 dark:text-slate-300">
                      {bA.playerName}{' '}
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                        ({bA.attributes.contact}/{bA.attributes.power}/{bA.attributes.speed}/
                        {bA.attributes.eye})
                      </span>
                    </td>
                    <td className="py-1.5 px-2 font-sans text-slate-900 dark:text-white">
                      {bB.playerName}{' '}
                      <span
                        className={`font-mono text-[10px] ${
                          attrChanged ? 'text-amber-600 dark:text-amber-300 font-bold' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        ({bB.attributes.contact}/{bB.attributes.power}/{bB.attributes.speed}/
                        {bB.attributes.eye})
                      </span>
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-600 dark:text-slate-300">
                      {bA.pa.toFixed(0)} → {bB.pa.toFixed(0)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-200">
                      {bA.hr.toFixed(1)} → <strong className="text-slate-900 dark:text-white">{bB.hr.toFixed(1)}</strong>
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-200">
                      {bA.rbi.toFixed(0)} →{' '}
                      <strong className="text-slate-900 dark:text-white">{bB.rbi.toFixed(0)}</strong>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {bA.opsPlus.toFixed(0)} →{' '}
                      <strong className="text-amber-600 dark:text-amber-300">{bB.opsPlus.toFixed(0)}</strong>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {bA.wrcPlus.toFixed(0)} →{' '}
                      <strong className="text-amber-600 dark:text-amber-300">{bB.wrcPlus.toFixed(0)}</strong>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {bA.war.toFixed(1)} →{' '}
                      <strong
                        className={
                          dWAR > 0.3
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : dWAR < -0.3
                            ? 'text-rose-600 dark:text-rose-400 font-bold'
                            : 'text-slate-900 dark:text-white'
                        }
                      >
                        {bB.war.toFixed(1)} ({formatDelta(dWAR, 1)})
                      </strong>
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        dRE24 > 0.5
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : dRE24 < -0.5
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {bB.re24.toFixed(1)} ({formatDelta(dRE24, 1)})
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        dWPA > 0.1
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : dWPA < -0.1
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {bB.wpa.toFixed(2)} ({formatDelta(dWPA, 2)})
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
