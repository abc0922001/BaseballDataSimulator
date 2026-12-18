import React from 'react';
import {
  Award,
  BarChart3,
  Flame,
  Gauge,
  Shield,
  Swords,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { formatGameRulesShortLabel } from '../engine/gameRules.ts';
import type { MonteCarloResult } from '../engine/types.ts';
import { EloChart } from './EloChart.tsx';

interface HeadToHeadViewProps {
  result: MonteCarloResult;
}

export const HeadToHeadView: React.FC<HeadToHeadViewProps> = ({ result }) => {
  const h2h = result.headToHeadSummary;
  if (!h2h) return null;

  const { teamA, teamB } = h2h;
  const lg = result.leagueAverages;
  const winPctAPct = teamA.avgWinPct * 100;
  const winPctBPct = teamB.avgWinPct * 100;
  const diffRPG = teamA.avgRunsPerGame - teamB.avgRunsPerGame;
  const actualEloDiff = teamA.avgElo - teamB.avgElo;
  const actualVsPreEstDiff = teamA.avgElo - teamA.estimatedElo;

  return (
    <div className="space-y-4">
      {/* Top Scoreboard & Win% Tug-of-War */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <Swords className="w-5 h-5 text-rose-500 dark:text-rose-400" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              兩隊 1v1 直接對戰戰績總覽 — {teamA.teamName} vs {teamB.teamName}
            </h2>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                result.gameRules.mode === 'mlbProGame'
                  ? 'bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700/70'
                  : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
              }`}
            >
              {formatGameRulesShortLabel(result.gameRules)}
            </span>
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
            模擬規模：{result.seasons} 季 × {h2h.gamesPerSeason.toLocaleString()} 場（共{' '}
            {h2h.totalGamesSimulated.toLocaleString()} 場，主客嚴格交替）· Seed #{result.seed}
          </div>
        </div>

        {/* Tug-of-war Win% Bar */}
        <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3 mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono mb-1.5">
            <div className="flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-bold">
                A 隊
              </span>
              <span className="font-sans font-bold text-slate-900 dark:text-white">
                {teamA.teamName}
              </span>
              <span className="text-blue-600 dark:text-blue-400 font-bold">
                {winPctAPct.toFixed(2)}% ({teamA.avgW.toFixed(1)}W - {teamA.avgL.toFixed(1)}L)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                {winPctBPct.toFixed(2)}% ({teamB.avgW.toFixed(1)}W - {teamB.avgL.toFixed(1)}L)
              </span>
              <span className="font-sans font-bold text-slate-900 dark:text-white">
                {teamB.teamName}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                B 隊
              </span>
            </div>
          </div>
          <div
            className="w-full h-3 rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800"
            role="img"
            aria-label={`A 隊勝率 ${winPctAPct.toFixed(1)}%，B 隊勝率 ${winPctBPct.toFixed(1)}%`}
          >
            <div
              className="bg-blue-600 transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, winPctAPct))}%` }}
            />
            <div
              className="bg-rose-500 transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, winPctBPct))}%` }}
            />
          </div>
        </div>

        {/* 6 KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {/* Card 1: Avg W-L */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              A 隊平均戰績 ({h2h.gamesPerSeason}場)
            </div>
            <div className="text-xl font-mono font-bold text-blue-600 dark:text-blue-400 mt-1">
              {teamA.avgW.toFixed(1)}W - {teamA.avgL.toFixed(1)}L
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              SD ±{teamA.stdDevW.toFixed(1)}W · 95% CI [{teamA.ci95W[0].toFixed(1)},{' '}
              {teamA.ci95W[1].toFixed(1)}]
            </div>
          </div>

          {/* Card 2: Season Winner % */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Trophy className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
              單季勝出率 (Season Win%)
            </div>
            <div className="text-xl font-mono font-bold text-amber-600 dark:text-amber-400 mt-1">
              A {teamA.seasonWinPct.toFixed(1)}%
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              B {teamB.seasonWinPct.toFixed(1)}% · 平手 {h2h.seasonTiePct.toFixed(1)}%
            </div>
          </div>

          {/* Card 3: Best-of-7 Theoretical Win% */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
              七戰四勝制 (BO7 奪冠率)
            </div>
            <div className="text-xl font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              A {teamA.bestOfSevenWinPct.toFixed(1)}%
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              B {teamB.bestOfSevenWinPct.toFixed(1)}% (依單場實測勝率推算)
            </div>
          </div>

          {/* Card 4: Runs Per Game Comparison */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" aria-hidden="true" />
              場均火力對比 (R/G)
            </div>
            <div className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-1">
              {teamA.avgRunsPerGame.toFixed(2)} vs {teamB.avgRunsPerGame.toFixed(2)}
            </div>
            <div
              className={`text-[11px] font-mono font-semibold mt-1 ${
                diffRPG >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              ΔR/G {diffRPG >= 0 ? '+' : ''}
              {diffRPG.toFixed(2)} · Pyth {teamA.avgPythWinPct.toFixed(3).replace(/^0/, '')}
            </div>
          </div>

          {/* Card 5: Zero-Sum Elo vs Pre-Match Estimate */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Gauge className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
              季末零和 Elo (A vs B)
            </div>
            <div className="text-lg font-mono font-bold text-indigo-600 dark:text-indigo-400 mt-1">
              {teamA.avgElo.toFixed(1)} vs {teamB.avgElo.toFixed(1)}
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              差 {actualEloDiff >= 0 ? '+' : ''}
              {actualEloDiff.toFixed(1)} · 賽前預估 A{' '}
              <span className="text-violet-600 dark:text-violet-400 font-semibold">
                {teamA.estimatedElo.toFixed(0)}
              </span>{' '}
              ({actualVsPreEstDiff >= 0 ? '+' : ''}
              {actualVsPreEstDiff.toFixed(1)})
            </div>
          </div>

          {/* Card 6: Clutch / Extra Innings / Shutouts */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" aria-hidden="true" />
              膠著與完封情境 (每季)
            </div>
            <div className="text-sm font-mono font-bold text-slate-900 dark:text-white mt-1">
              1分差 {teamA.oneRunW.toFixed(1)}W-{teamA.oneRunL.toFixed(1)}L
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              延長 {teamA.extraInningW.toFixed(1)}-{teamA.extraInningL.toFixed(1)} · 完封 A{' '}
              {teamA.shutoutW.toFixed(1)} / B {teamB.shutoutW.toFixed(1)}
            </div>
          </div>
        </div>

        {/* League Environment Strip */}
        <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            兩隊合計對戰打擊環境：
          </span>
          <span>
            AVG <strong className="text-slate-800 dark:text-slate-200">{lg.avg.toFixed(3).replace(/^0/, '')}</strong> ·
            OBP <strong className="text-slate-800 dark:text-slate-200">{lg.obp.toFixed(3).replace(/^0/, '')}</strong> ·
            SLG <strong className="text-slate-800 dark:text-slate-200">{lg.slg.toFixed(3).replace(/^0/, '')}</strong> ·
            OPS <strong className="text-slate-800 dark:text-slate-200">{lg.ops.toFixed(3).replace(/^0/, '')}</strong> ·
            wOBA <strong className="text-slate-800 dark:text-slate-200">{lg.woba.toFixed(3).replace(/^0/, '')}</strong> ·
            單隊場均 <strong className="text-slate-800 dark:text-slate-200">{lg.runsPerGame.toFixed(2)} R/G</strong>
          </span>
        </div>

        {/* Rule Impact Strip */}
        {result.gameRules.mode === 'mlbProGame' && (
          <div className="mt-2 pt-2.5 border-t border-amber-200/80 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg px-3 py-2">
            <span className="font-sans font-semibold flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              遊戲規則影響觀測（每季平均）：
            </span>
            <span>
              最大局數 <strong>{result.ruleImpact.maxInningsObserved} 局</strong> ·
              12 局戰 <strong>{result.ruleImpact.twelfthInningGames.toFixed(1)} 場</strong> ·
              保底再見 <strong>{result.ruleImpact.guaranteedWalkOffGames.toFixed(1)} 場</strong> ·
              A 隊降溫打席 <strong>{result.ruleImpact.userTeamCooledPA.toFixed(0)} PA ({result.ruleImpact.userTeamCooledPAPct.toFixed(2)}%)</strong>
            </span>
          </div>
        )}
      </div>

      {/* Dual Zero-Sum Elo Trajectory Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Gauge className="w-5 h-5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              A 隊 vs B 隊 零和 Elo 交鋒軌跡（每季開季 1500 · 嚴格守恆 Elo_A + Elo_B = 3000）
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            賽前預估勝率 A {(h2h.preMatchExpectedWinPctA * 100).toFixed(1)}% · 實測勝率{' '}
            {winPctAPct.toFixed(1)}%
          </span>
        </div>

        <EloChart
          primaryTrajectory={h2h.teamAEloTrajectory}
          primaryLabel={`A 隊：${teamA.teamName}`}
          secondaryTrajectory={h2h.teamBEloTrajectory}
          secondaryLabel={`B 隊：${teamB.teamName}`}
          seasons={result.seasons}
        />
      </div>

      {/* Slot-by-Slot 1~9 Head-to-Head Batter Comparison Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              1～9 棒正面對決數據比較表（每季 {h2h.gamesPerSeason.toLocaleString()} 場平均）
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              逐棒次並列檢視 A 隊（藍）與 B 隊（紅）打者配點、OPS、HR、wRC+、WAR 與 WPA 消長
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="text-blue-600 dark:text-blue-400 font-semibold">
              A 隊預算：{teamA.totalBudgetUsed} 點
            </span>
            <span className="text-rose-600 dark:text-rose-400 font-semibold">
              B 隊預算：{teamB.totalBudgetUsed} 點
            </span>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="兩隊 1 至 9 棒逐棒次對決數據表"
          className="overflow-x-auto"
        >
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 uppercase">
                <th scope="col" className="py-2 px-2">棒次</th>
                <th scope="col" className="py-2 px-2">A 隊打者 (C/P/S/E)</th>
                <th scope="col" className="py-2 px-2">B 隊打者 (C/P/S/E)</th>
                <th scope="col" className="py-2 px-2 text-right">OPS (A vs B)</th>
                <th scope="col" className="py-2 px-2 text-right">HR (A vs B)</th>
                <th scope="col" className="py-2 px-2 text-right">wRC+ (A vs B)</th>
                <th scope="col" className="py-2 px-2 text-right">WAR (A vs B)</th>
                <th scope="col" className="py-2 px-2 text-right">ΔWAR (A-B)</th>
                <th scope="col" className="py-2 px-2 text-right">WPA (A vs B)</th>
                <th scope="col" className="py-2 px-2 text-right">RE24 (A vs B)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
              {h2h.teamABatters.map((bA, idx) => {
                const bB = h2h.teamBBatters[idx];
                const dWAR = bA.war - bB.war;
                return (
                  <tr
                    key={bA.slot}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <th scope="row" className="py-2 px-2 text-left font-bold text-indigo-600 dark:text-indigo-400">
                      #{bA.slot}
                    </th>
                    <td className="py-2 px-2 font-sans text-slate-900 dark:text-white">
                      <span className="font-semibold text-blue-700 dark:text-blue-300">
                        {bA.playerName}
                      </span>{' '}
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        ({bA.attributes.contact}/{bA.attributes.power}/
                        {bA.attributes.speed}/{bA.attributes.eye})
                      </span>
                    </td>
                    <td className="py-2 px-2 font-sans text-slate-900 dark:text-white">
                      <span className="font-semibold text-rose-700 dark:text-rose-300">
                        {bB.playerName}
                      </span>{' '}
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        ({bB.attributes.contact}/{bB.attributes.power}/
                        {bB.attributes.speed}/{bB.attributes.eye})
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right">
                      <span className="text-blue-600 dark:text-blue-400">
                        {bA.ops.toFixed(3).replace(/^0/, '')}
                      </span>{' '}
                      <span className="text-slate-400">/</span>{' '}
                      <span className="text-rose-600 dark:text-rose-400">
                        {bB.ops.toFixed(3).replace(/^0/, '')}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right">
                      {bA.hr.toFixed(1)} / {bB.hr.toFixed(1)}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {bA.wrcPlus.toFixed(0)} / {bB.wrcPlus.toFixed(0)}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {bA.war.toFixed(1)} / {bB.war.toFixed(1)}
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-bold ${
                        dWAR > 0.2
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : dWAR < -0.2
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {dWAR >= 0 ? '+' : ''}
                      {dWAR.toFixed(1)}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {bA.wpa >= 0 ? '+' : ''}
                      {bA.wpa.toFixed(2)} / {bB.wpa >= 0 ? '+' : ''}
                      {bB.wpa.toFixed(2)}
                    </td>
                    <td className="py-2 px-2 text-right">
                      {bA.re24 >= 0 ? '+' : ''}
                      {bA.re24.toFixed(1)} / {bB.re24 >= 0 ? '+' : ''}
                      {bB.re24.toFixed(1)}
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
