import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BarChart3,
  Crosshair,
  Eye,
  EyeOff,
  Gauge,
  Medal,
  Search,
  Shield,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { INITIAL_ELO, computeExpectedWinProb } from '../engine/elo.ts';
import { formatGameRulesShortLabel } from '../engine/gameRules.ts';
import { getRankedScaleFactor } from '../engine/rankedMode.ts';
import type {
  MonteCarloResult,
  RankedStatScale,
  RankedTeamSummary,
} from '../engine/types.ts';
import { EloChart } from './EloChart.tsx';
import { RankedDistributionChart } from './RankedDistributionChart.tsx';

interface RankedStandingsViewProps {
  result: MonteCarloResult;
  statScale: RankedStatScale;
  onChangeStatScale: (scale: RankedStatScale) => void;
}

type TableFilter = 'all' | 'top25' | 'aroundMe';
type SortKey =
  | 'eloRank'
  | 'recordRank'
  | 'avgElo'
  | 'hiddenElo'
  | 'avgW'
  | 'avgWinPct'
  | 'avgPythWinPct'
  | 'avgRunsPerGame'
  | 'avgRunsAllowedPerGame'
  | 'avgRunDiff'
  | 'avgEloRank';

export const RankedStandingsView: React.FC<RankedStandingsViewProps> = ({
  result,
  statScale,
  onChangeStatScale,
}) => {
  const ranked = result.rankedSummary;
  const [filterMode, setFilterMode] = useState<TableFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHiddenElo, setShowHiddenElo] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('eloRank');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const userRowRef = useRef<HTMLTableRowElement | null>(null);

  const gamesPerSeason = ranked?.config.gamesPerSeason ?? result.gamesPerSeason ?? 1000;
  const scale = getRankedScaleFactor(statScale, gamesPerSeason);
  const scaleLabel = statScale === 'per162' ? '換算 162 場' : `${gamesPerSeason.toLocaleString()} 場`;

  const handleSortClick = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'eloRank' || key === 'recordRank' || key === 'avgEloRank');
    }
  };

  const filteredStandings = useMemo(() => {
    if (!ranked) return [];
    const userRank = ranked.userTeam.eloRank;
    const q = searchQuery.trim().toLowerCase();

    let list = ranked.standings.filter((t) => {
      if (q) {
        const matchName = t.teamName.toLowerCase().includes(q);
        const matchAbbrev = t.teamAbbrev.toLowerCase().includes(q);
        if (!matchName && !matchAbbrev) return false;
      }
      if (filterMode === 'top25') {
        return t.eloRank <= 25;
      }
      if (filterMode === 'aroundMe') {
        return Math.abs(t.eloRank - userRank) <= 10;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      const valA =
        sortKey === 'hiddenElo'
          ? a.hiddenElo ?? a.estimatedElo ?? -1
          : a[sortKey];
      const valB =
        sortKey === 'hiddenElo'
          ? b.hiddenElo ?? b.estimatedElo ?? -1
          : b[sortKey];
      if (valA === valB) return a.eloRank - b.eloRank;
      return sortAsc ? valA - valB : valB - valA;
    });

    return list;
  }, [ranked, filterMode, searchQuery, sortKey, sortAsc]);

  if (!ranked) {
    return null;
  }

  const u = ranked.userTeam;
  const lg = result.leagueAverages;
  const userEstElo = u.estimatedElo ?? result.userEstimatedElo;
  const actualVsEstDiff =
    userEstElo !== undefined && userEstElo !== null ? u.avgElo - userEstElo : null;
  const scaledGames = u.avgG * scale;
  const scaledW = u.avgW * scale;
  const scaledL = u.avgL * scale;
  const scaledRunDiff = u.avgRunDiff * scale;
  const scaledPythW = u.avgPythW * scale;
  const topPct = ((u.eloRank / ranked.totalTeams) * 100).toFixed(1);

  const handleLocateMe = () => {
    setFilterMode('all');
    setSearchQuery('');
    setTimeout(() => {
      userRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortAsc ? (
      <ArrowUp className="w-3 h-3 inline ml-0.5" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 inline ml-0.5" aria-hidden="true" />
    );
  };

  const columns: { key: SortKey; label: string; title: string; align?: 'left' | 'right' }[] = [
    { key: 'eloRank', label: 'Elo名次', title: '依季末顯示 Elo 降冪排名 (主名次)', align: 'left' },
    { key: 'recordRank', label: '戰績名次', title: '依勝敗戰績勝率排名 (副名次)', align: 'right' },
    { key: 'avgElo', label: '顯示Elo', title: '開季皆從 1500 起算，季末顯示 Elo 均值', align: 'right' },
    ...(showHiddenElo
      ? [
          {
            key: 'hiddenElo' as SortKey,
            label: '隱藏/預估Elo',
            title: '對手為抽樣隱藏 Elo；主角隊為依四維配點預估之理論 Elo',
            align: 'right' as const,
          },
        ]
      : []),
    { key: 'avgW', label: `勝 (${scaleLabel})`, title: '平均勝場', align: 'right' },
    { key: 'avgWinPct', label: '勝率', title: '平均勝率', align: 'right' },
    { key: 'avgPythWinPct', label: '畢氏勝率', title: '畢氏期望勝率', align: 'right' },
    { key: 'avgRunsPerGame', label: 'R/G', title: '場均得分', align: 'right' },
    { key: 'avgRunsAllowedPerGame', label: 'RA/G', title: '場均失分', align: 'right' },
    { key: 'avgRunDiff', label: `得失差`, title: `單季得失分差 (${scaleLabel})`, align: 'right' },
    { key: 'avgEloRank', label: '平均季名次', title: '100 季單季 Elo 名次平均', align: 'right' },
  ];

  return (
    <div className="space-y-4">
      {/* Top Hero Cards for User Team */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              100 隊排名賽我的成績摘要 — {u.teamName}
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

          {/* Scale Switcher: Raw 1000 Games vs Per-162 Games */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              成績顯示尺度：
            </span>
            <div
              role="group"
              aria-label="成績顯示場數換算切換"
              className="flex rounded-lg bg-slate-100 dark:bg-slate-950 p-0.5 border border-slate-200 dark:border-slate-800 text-xs"
            >
              <button
                type="button"
                aria-pressed={statScale === 'raw1000'}
                onClick={() => onChangeStatScale('raw1000')}
                className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                  statScale === 'raw1000'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {gamesPerSeason.toLocaleString()} 場原始成績
              </button>
              <button
                type="button"
                aria-pressed={statScale === 'per162'}
                onClick={() => onChangeStatScale('per162')}
                className={`px-2.5 py-1 rounded-md font-semibold transition cursor-pointer ${
                  statScale === 'per162'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                換算 162 場 (MLB 單季)
              </button>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {result.seasons} 季 × {gamesPerSeason.toLocaleString()} 場 · Seed #{result.seed}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {/* Card 1: Elo Rank */}
          <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 rounded-lg p-3">
            <div className="text-[11px] text-blue-700 dark:text-blue-300 flex items-center gap-1 font-semibold">
              <Medal className="w-3.5 h-3.5" aria-hidden="true" />
              Elo 總榜名次 (主排名)
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-mono font-extrabold text-blue-700 dark:text-blue-300">
                #{u.eloRank}
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                / {ranked.totalTeams} (Top {topPct}%)
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1">
              季平均 #{u.avgEloRank.toFixed(1)} · 中位 #{u.medianEloRank} · [{u.bestEloRank}~{u.worstEloRank}]
            </div>
          </div>

          {/* Card 2: End-of-Season Display Elo vs Estimated Elo */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              季末實際 Elo vs 配點預估
            </div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-xl font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {u.avgElo.toFixed(1)}
              </span>
              <span
                className={`text-[11px] font-mono font-semibold ${
                  u.deltaElo >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {u.deltaElo >= 0 ? '+' : ''}
                {u.deltaElo.toFixed(1)}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              {userEstElo !== undefined && userEstElo !== null && actualVsEstDiff !== null ? (
                <>
                  預估 <strong className="text-violet-600 dark:text-violet-400">{userEstElo.toFixed(1)}</strong> · 實測{' '}
                  <span
                    className={
                      actualVsEstDiff >= 0
                        ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                        : 'font-semibold text-rose-600 dark:text-rose-400'
                    }
                  >
                    {actualVsEstDiff >= 0 ? '+' : ''}
                    {actualVsEstDiff.toFixed(1)}
                  </span>
                </>
              ) : (
                <>
                  開季 1500 · SD ±{u.stdDevElo.toFixed(1)} · Peak {u.peakElo.toFixed(0)}
                </>
              )}
            </div>
          </div>

          {/* Card 3: Record & Record Rank */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>平均戰績 ({scaleLabel})</span>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                戰績 #{u.recordRank}
              </span>
            </div>
            <div className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-1">
              {scaledW.toFixed(1)}W - {scaledL.toFixed(1)}L
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              勝率 {u.avgWinPct.toFixed(3).replace(/^0/, '')} · {scaledGames.toFixed(0)} 場制
            </div>
          </div>

          {/* Card 4: Runs & Pyth */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" aria-hidden="true" />
              得分火力與畢氏勝率
            </div>
            <div className="text-lg font-mono font-bold text-slate-900 dark:text-white mt-1">
              {u.avgRunsPerGame.toFixed(2)}{' '}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                R/G (失 {u.avgRunsAllowedPerGame.toFixed(2)})
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              Pyth {u.avgPythWinPct.toFixed(3).replace(/^0/, '')} ({scaledPythW.toFixed(1)}W) · 差{' '}
              {scaledRunDiff >= 0 ? '+' : ''}
              {scaledRunDiff.toFixed(0)}
            </div>
          </div>

          {/* Card 5: Rank #1 & Top 10% */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Award className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" aria-hidden="true" />
              奪冠與前十率 (100 隊)
            </div>
            <div className="text-xl font-mono font-bold text-amber-600 dark:text-amber-400 mt-1">
              {u.top10Pct.toFixed(1)}%
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                Top 10
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              單季奪冠 (#1)：{u.rank1Pct.toFixed(1)}%
            </div>
          </div>

          {/* Card 6: Top 25% & Top 50% */}
          <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" aria-hidden="true" />
              前段班達成率
            </div>
            <div className="text-xl font-mono font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              {u.top25Pct.toFixed(1)}%
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                Top 25
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
              前 50 名率：{u.top50Pct.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* League Environment Strip */}
        <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            主角隊對戰實測環境 (對 1500 對手理論勝率 {(computeExpectedWinProb(u.avgElo, INITIAL_ELO) * 100).toFixed(1)}%)：
          </span>
          <span>
            AVG <strong className="text-slate-800 dark:text-slate-200">{lg.avg.toFixed(3).replace(/^0/, '')}</strong> ·
            OBP <strong className="text-slate-800 dark:text-slate-200">{lg.obp.toFixed(3).replace(/^0/, '')}</strong> ·
            SLG <strong className="text-slate-800 dark:text-slate-200">{lg.slg.toFixed(3).replace(/^0/, '')}</strong> ·
            OPS <strong className="text-slate-800 dark:text-slate-200">{lg.ops.toFixed(3).replace(/^0/, '')}</strong> ·
            wOBA <strong className="text-slate-800 dark:text-slate-200">{lg.woba.toFixed(3).replace(/^0/, '')}</strong>
          </span>
        </div>

        {/* Rule Impact Diagnostics Strip (only when mlbProGame is active) */}
        {result.gameRules.mode === 'mlbProGame' && (
          <div className="mt-2 pt-2.5 border-t border-amber-200/80 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg px-3 py-2">
            <span className="font-sans font-semibold">
              遊戲規則影響觀測（每季平均）：
            </span>
            <span>
              最大局數 <strong>{result.ruleImpact.maxInningsObserved} 局</strong> ·
              12 局戰 <strong>{result.ruleImpact.twelfthInningGames.toFixed(1)} 場</strong> ·
              保底再見 <strong>{result.ruleImpact.guaranteedWalkOffGames.toFixed(1)} 場</strong> ·
              主角隊降溫打席 <strong>{result.ruleImpact.userTeamCooledPA.toFixed(0)} PA ({result.ruleImpact.userTeamCooledPAPct.toFixed(2)}%)</strong>
            </span>
          </div>
        )}
      </div>

      {/* Charts Row: Hidden Elo Distribution + 1000-Game Trajectory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
          <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
            <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              99 對手隱藏 Elo 分佈 (1200–1900)
            </h3>
          </div>
          <RankedDistributionChart
            bins={ranked.distributionBins}
            eloMin={ranked.config.eloMin}
            eloMax={ranked.config.eloMax}
            userElo={u.avgElo}
            userEstimatedElo={userEstElo ?? undefined}
            userEloRank={u.eloRank}
            totalTeams={ranked.totalTeams}
            opponentMean={ranked.opponentHiddenEloMean}
            opponentStdDev={ranked.opponentHiddenEloStdDev}
            opponentMin={ranked.opponentHiddenEloMin}
            opponentMax={ranked.opponentHiddenEloMax}
          />
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                全 100 隊開季 1500 · 主角隊 {gamesPerSeason.toLocaleString()} 場顯示 Elo 軌跡
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              每 5 場採樣 · ±1 SD 與極值包絡
            </span>
          </div>
          <EloChart
            primaryTrajectory={result.userEloTrajectory}
            primaryLabel={`${u.teamName} (${result.seasons}季)`}
            seasons={result.seasons}
            estimatedElo={userEstElo ?? undefined}
          />
        </div>
      </div>

      {/* 100-Team Standings Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs dark:shadow-lg transition-colors space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              100 隊排名賽完整排行榜（主排名：季末顯示 Elo · 副排名：勝敗戰績）
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              開季全聯盟顯示 Elo 統一為 1500，每輪依目前顯示 Elo 相近配對（±40 天梯制），穩態勝率趨近 .500，強弱主要體現於顯示 Elo 與名次
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter buttons */}
            <div className="flex rounded-lg bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                  filterMode === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                全部 100 隊
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('top25')}
                className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                  filterMode === 'top25'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                前 25 名
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('aroundMe')}
                className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                  filterMode === 'aroundMe'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                我前後 ±10 名
              </button>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜尋隊名..."
                aria-label="搜尋隊伍名稱"
                className="pl-7 pr-2.5 py-1.5 w-36 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg text-xs text-slate-900 dark:text-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Toggle Hidden Elo */}
            <button
              type="button"
              onClick={() => setShowHiddenElo((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              {showHiddenElo ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  隱藏 Elo：顯示
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  隱藏 Elo：遮蔽
                </>
              )}
            </button>

            {/* Jump to User Team */}
            <button
              type="button"
              onClick={handleLocateMe}
              className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shadow-xs"
            >
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
              定位我的名次 (#{u.eloRank})
            </button>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="100 隊排名賽總榜"
          className="overflow-x-auto max-h-[540px] overflow-y-auto"
        >
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900 shadow-2xs">
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 select-none">
                {columns.slice(0, 1).map((col) => (
                  <th key={col.key} scope="col" className="py-2 px-2">
                    <button
                      type="button"
                      title={col.title}
                      onClick={() => handleSortClick(col.key)}
                      className="inline-flex items-center font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {col.label}
                      {renderSortIcon(col.key)}
                    </button>
                  </th>
                ))}
                <th scope="col" className="py-2 px-2 font-sans">
                  隊伍名稱
                </th>
                {columns.slice(1).map((col) => (
                  <th key={col.key} scope="col" className="py-2 px-2 text-right">
                    <button
                      type="button"
                      title={col.title}
                      onClick={() => handleSortClick(col.key)}
                      className="inline-flex items-center justify-end font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {col.label}
                      {renderSortIcon(col.key)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
              {filteredStandings.map((t: RankedTeamSummary) => {
                const tW = t.avgW * scale;
                const tL = t.avgL * scale;
                const tDiff = t.avgRunDiff * scale;
                return (
                  <tr
                    key={t.teamId}
                    ref={t.isUserTeam ? userRowRef : undefined}
                    className={
                      t.isUserTeam
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-950 dark:text-blue-100 font-bold'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-1.5 px-2 font-bold">
                      <span
                        className={`inline-flex items-center justify-center min-w-7 px-1.5 py-0.5 rounded ${
                          t.eloRank === 1
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : t.eloRank <= 10
                            ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300'
                            : t.isUserTeam
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        #{t.eloRank}
                      </span>
                    </td>
                    <th scope="row" className="py-1.5 px-2 font-sans text-left font-normal">
                      <div className="flex items-center gap-1.5">
                        <span className={t.isUserTeam ? 'font-bold text-blue-900 dark:text-white' : 'font-medium'}>
                          {t.teamName}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                          {t.teamAbbrev}
                        </span>
                        {t.isUserTeam && (
                          <span className="px-1.5 py-0.2 bg-blue-600 text-white rounded text-[9px] font-bold">
                            USER
                          </span>
                        )}
                      </div>
                    </th>
                    <td className="py-1.5 px-2 text-right text-emerald-700 dark:text-emerald-400">
                      #{t.recordRank}
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        t.deltaElo > 15
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : t.deltaElo < -15
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {t.avgElo.toFixed(1)}
                    </td>
                    {showHiddenElo && (
                      <td className="py-1.5 px-2 text-right text-slate-500 dark:text-slate-400 font-sans">
                        {t.hiddenElo === null ? (
                          t.estimatedElo !== undefined && t.estimatedElo !== null ? (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 font-mono">
                              預估 {t.estimatedElo.toFixed(0)}
                              <span
                                className={
                                  t.avgElo - t.estimatedElo >= 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-700 dark:text-rose-400'
                                }
                              >
                                ({t.avgElo - t.estimatedElo >= 0 ? '+' : ''}
                                {(t.avgElo - t.estimatedElo).toFixed(0)})
                              </span>
                            </span>
                          ) : (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              無 (自訂打線)
                            </span>
                          )
                        ) : (
                          <span className="font-mono">{t.hiddenElo.toFixed(0)}</span>
                        )}
                      </td>
                    )}
                    <td className="py-1.5 px-2 text-right">
                      {tW.toFixed(1)}-{tL.toFixed(1)}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      {t.avgWinPct.toFixed(3).replace(/^0/, '')}
                    </td>
                    <td className="py-1.5 px-2 text-right text-blue-600 dark:text-blue-400">
                      {t.avgPythWinPct.toFixed(3).replace(/^0/, '')}
                    </td>
                    <td className="py-1.5 px-2 text-right">{t.avgRunsPerGame.toFixed(2)}</td>
                    <td className="py-1.5 px-2 text-right">{t.avgRunsAllowedPerGame.toFixed(2)}</td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        tDiff >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {tDiff >= 0 ? '+' : ''}
                      {tDiff.toFixed(0)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-500 dark:text-slate-400">
                      #{t.avgEloRank.toFixed(1)}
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
